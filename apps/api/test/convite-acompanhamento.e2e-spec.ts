import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import * as relogioCref from '../src/cadastro-profissional/revalidacao-cref';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { EmailVerificationMailer } from '../src/email-verification/email-verification.mailer';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'convites-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const route = '/api/v1/convites-acompanhamento';
const cadastroRoute = '/api/v1/cadastro-profissional';
const pilotoRoute = '/api/v1/piloto-profissional';
const emailRoute = '/api/v1/account/email-verification';
const prefix = `convite-${randomUUID()}`;
const address = (label: string) => `${prefix}-${label}@example.test`;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const dados = { nome: 'Personal de teste', numeroRegistro: '1234-G/SP', conselhoRegional: 'CREF4/SP' };
const cip = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');

describe('Convites de acompanhamento (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let operadora: { id: string; token: string };
  const ambienteAnterior = {
    PILOTO_PROFISSIONAL_EQUIPE: process.env.PILOTO_PROFISSIONAL_EQUIPE,
    CADASTRO_PROFISSIONAL_REVISORES: process.env.CADASTRO_PROFISSIONAL_REVISORES,
  };
  const enviarConvite = jest.fn<Promise<boolean>, [string, string]>();
  const enviarCodigo = jest.fn<Promise<boolean>, [string, string]>();

  const http = () => request(app.getHttpServer());
  const enviar = (token: string, email: string) => http().post(route).auth(token, { type: 'bearer' }).send({ email });
  const operar = (op: 'consultar' | 'aceitar', sessao: string, token: string) =>
    http().post(`${route}/${op}`).auth(sessao, { type: 'bearer' }).send({ token });
  const liberar = (userId: string) => http().put(`${pilotoRoute}/equipe/${userId}`).auth(operadora.token, { type: 'bearer' });

  async function conta(label: string, role: 'personal' | 'verificada' | 'pendente' = 'verificada') {
    const user = await prisma.user.create({
      data: {
        email: address(label),
        password: randomUUID(),
        emailVerifiedAt: role === 'verificada' ? new Date() : null,
        cadastroProfissional: role === 'personal' ? {
          create: {
            estado: 'APROVADO', nome: label, numeroRegistro: '1234', conselhoRegional: 'CREF',
            revisadoEm: new Date(), revisorId: 'revisor-fixture',
            validadeCip: new Date('2099-12-31'),
          },
        } : undefined,
      },
    });
    if (role === 'personal') await liberar(user.id).expect(200);
    const token = app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { ...user, token };
  }

  async function convite(personalToken: string, email: string) {
    await enviar(personalToken, email).expect(200, { estado: 'enviado' });
    const [to, credential] = enviarConvite.mock.calls.at(-1)!;
    expect(to).toBe(email);
    expect(credential).toMatch(/^[a-f0-9]{64}$/);
    return credential;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
      .overrideProvider(EmailVerificationMailer).useValue({ send: enviarCodigo })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    operadora = await conta('operadora');
    process.env.PILOTO_PROFISSIONAL_EQUIPE = operadora.id;
    process.env.CADASTRO_PROFISSIONAL_REVISORES = operadora.id;
  });

  beforeEach(() => {
    enviarConvite.mockReset().mockResolvedValue(true);
    enviarCodigo.mockReset().mockResolvedValue(true);
  });

  afterEach(() => { jest.restoreAllMocks(); });

  afterAll(async () => {
    for (const [chave, valor] of Object.entries(ambienteAnterior)) {
      if (valor === undefined) delete process.env[chave];
      else process.env[chave] = valor;
    }
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await app?.close();
  });

  it('expõe contrato autenticado e encaminha a credencial no fragmento do navegador', async () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    expect(paths[route].post?.security).toEqual([{ bearer: [] }]);
    expect(paths[`${route}/aceitar`].post?.responses?.['200']).toMatchObject({
      content: { 'application/json': { schema: { oneOf: [expect.any(Object), expect.any(Object)] } } },
    });
    expect(components?.schemas?.CredencialConviteAcompanhamentoDto).toMatchObject({
      properties: { token: { writeOnly: true } },
    });

    const token = randomBytes(32).toString('hex');
    const response = await http().get(`${route}/abrir`).expect(200).expect('Referrer-Policy', 'no-referrer');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(token);
    const script = response.text.match(/<script>([\s\S]+)<\/script>/)![1];
    expect(response.headers['content-security-policy']).toContain(createHash('sha256').update(script).digest('base64'));
    const nodes = new Map(['title', 'help', 'invalid', 'open'].map((id) => [id, { hidden: true, href: '' }]));
    const history = { replaceState: jest.fn() };
    runInNewContext(script, {
      navigator: { language: 'en-US' },
      document: { documentElement: {}, getElementById: (id: string) => nodes.get(id) },
      location: { hash: `#token=${token}`, pathname: `${route}/abrir` },
      history,
    });
    expect(history.replaceState).toHaveBeenCalledWith(null, '', `${route}/abrir`);
    expect(nodes.get('open')).toMatchObject({ hidden: false, href: `academia://convite#token=${token}` });
  });

  it('exige sessão e aprovação, rejeita entradas inválidas e permite recuperar entrega', async () => {
    const personal = await conta('entrega-personal', 'personal');
    const aluno = await conta('entrega-aluno');
    const pendente = await conta('entrega-pendente', 'pendente');
    await prisma.cadastroProfissional.create({
      data: { userId: pendente.id, nome: 'Pendente', numeroRegistro: '1', conselhoRegional: 'CREF' },
    });
    await http().post(route).send({ email: aluno.email }).expect(401);
    await http().post(`${route}/aceitar`).expect(401);
    await http().post(`${route}/consultar`).expect(401);
    await enviar(aluno.token, personal.email).expect(403);
    await enviar(pendente.token, aluno.email).expect(403);
    await enviar(personal.token, 'invalido').expect(400);
    await operar('aceitar', aluno.token, 'invalido').expect(400);
    expect(enviarConvite).not.toHaveBeenCalled();

    enviarConvite.mockResolvedValueOnce(false);
    await enviar(personal.token, aluno.email).expect(200, { estado: 'falha-entrega' });
    const credencial = await convite(personal.token, aluno.email);
    expect(enviarConvite).toHaveBeenCalledTimes(2);
    expect(credencial).not.toBe(enviarConvite.mock.calls[0][1]);
    const stored = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(credencial) } });
    expect(stored).toMatchObject({ email: aluno.email, tokenHash: digest(credencial) });
    expect(stored.expiraEm.getTime() - stored.criadoEm.getTime()).toBe(72 * 3_600_000);
    expect(JSON.stringify(stored)).not.toContain(credencial);
  });

  it('retoma após criar a conta e confirmar o e-mail, recusando o link encaminhado e a autocandidatura', async () => {
    const personal = await conta('novo-personal', 'personal');
    const email = address('novo-aluno');
    const credential = await convite(personal.token, email);
    const outro = await prisma.user.create({ data: {
      email: email.replace('-novo-aluno', '-novo-ALUNO'), password: randomUUID(), emailVerifiedAt: new Date(),
    } });
    const outroToken = app.get(JwtService).sign({ sub: outro.id }, { secret: process.env.JWT_ACCESS_SECRET });
    await operar('consultar', outroToken, credential).expect(200, { estado: 'conta-incorreta' });
    await operar('aceitar', outroToken, credential).expect(200, { estado: 'conta-incorreta' });

    const proprio = await convite(personal.token, personal.email);
    await operar('aceitar', personal.token, proprio).expect(200, { estado: 'invalido' });
    const registration = await http().post('/api/v1/auth/register').send({ email, password: randomUUID() }).expect(201);
    const aluno = registration.body.accessToken as string;
    await operar('aceitar', aluno, credential).expect(200, { estado: 'confirmar-email' });
    await http().post(`${emailRoute}/request`).auth(aluno, { type: 'bearer' }).expect(200);
    const [[destinatario, code]] = enviarCodigo.mock.calls;
    expect(destinatario).toBe(email);
    await http().post(`${emailRoute}/confirm`).auth(aluno, { type: 'bearer' }).send({ code }).expect(200);
    const consulta = await operar('consultar', aluno, credential).expect(200);
    expect(consulta.body).toMatchObject({ estado: 'disponivel', personal: 'novo-personal', expiraEm: expect.any(String) });
    expect(consulta.text).not.toContain(credential);
    const resultado = await operar('aceitar', aluno, credential).expect(200);
    expect(resultado.body).toEqual({ estado: 'aceito', vinculoId: expect.any(String) });
    await operar('aceitar', aluno, credential).expect(200, resultado.body);
    await operar('aceitar', outroToken, credential).expect(200, { estado: 'conta-incorreta' });
  });

  it('recusa expiração e reavalia a habilitação sem consumir o convite', async () => {
    const personal = await conta('prazo-personal', 'personal');
    const aluno = await conta('prazo-aluno');
    const expirado = await convite(personal.token, aluno.email);
    await prisma.conviteAcompanhamento.update({ where: { tokenHash: digest(expirado) }, data: { expiraEm: new Date(0) } });
    await operar('consultar', aluno.token, expirado).expect(200, { estado: 'expirado' });
    await operar('aceitar', aluno.token, expirado).expect(200, { estado: 'expirado' });
    const atual = await convite(personal.token, aluno.email);
    const where = { userId: personal.id };
    await prisma.cadastroProfissional.update({ where, data: { estado: 'RECUSADO' } });
    await operar('aceitar', aluno.token, atual).expect(200, { estado: 'personal-indisponivel' });
    expect(await prisma.vinculoAcompanhamento.count({ where: { alunoId: aluno.id } })).toBe(0);
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id, aceitoEm: null } })).toBe(2);
    await prisma.cadastroProfissional.update({ where, data: { estado: 'APROVADO' } });
    await operar('aceitar', aluno.token, atual).expect(200).expect(({ body }) => {
      expect(body.estado).toBe('aceito');
    });
  });

  it('exige piloto após a aprovação e volta a emitir e aceitar após revalidar a CIP vencida', async () => {
    const relogio = jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2030-06-02T02:59:59Z'));
    const personal = await conta('cref-personal');
    const aluno = await conta('cref-aluno');
    const outroAluno = await conta('cref-outro');
    const autenticacao = { type: 'bearer' } as const;
    const { body: pedido } = await http().post(cadastroRoute).auth(personal.token, autenticacao).send(dados).expect(201);
    const revisar = (rodada: number, validadeCip: string) => http().post(`${cadastroRoute}/revisao/${pedido.id}`)
      .auth(operadora.token, autenticacao).send({ resultado: 'APROVADO', rodada, validadeCip }).expect(200);
    await revisar(1, '2030-06-01');
    await enviar(personal.token, aluno.email).expect(403);
    expect(enviarConvite).not.toHaveBeenCalled();
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id } })).toBe(0);

    await liberar(personal.id).expect(200);
    const anterior = await convite(personal.token, outroAluno.email);
    const { body: aceito } = await operar('aceitar', outroAluno.token, anterior).expect(200);
    expect(aceito.estado).toBe('aceito');
    const atual = await convite(personal.token, aluno.email);
    await operar('consultar', aluno.token, atual).expect(200).expect(({ body }) => expect(body.estado).toBe('disponivel'));

    relogio.mockReturnValue(new Date('2030-06-02T03:00:00Z'));
    await enviar(personal.token, aluno.email).expect(403);
    await operar('consultar', aluno.token, atual).expect(200, { estado: 'personal-indisponivel' });
    await operar('aceitar', aluno.token, atual).expect(200, { estado: 'personal-indisponivel' });
    await operar('consultar', outroAluno.token, anterior).expect(200, aceito);
    await http().get(pilotoRoute).auth(personal.token, autenticacao).expect(200, { acessoLiberado: true });
    await http().get('/api/v1/treinos').auth(personal.token, autenticacao).expect(200);
    await expect(app.get(CadastroProfissionalService).exigirAprovacao(personal.id)).resolves.toBeUndefined();
    expect(await prisma.vinculoAcompanhamento.findMany({ where: { personalId: personal.id } }))
      .toEqual([expect.objectContaining({ id: aceito.vinculoId, alunoId: outroAluno.id, encerradoEm: null })]);
    expect(await prisma.conviteAcompanhamento.findUnique({ where: { tokenHash: digest(atual) } }))
      .toMatchObject({ aceitoEm: null, vinculoId: null });

    await http().post(`${cadastroRoute}/reapresentacao`).auth(personal.token, autenticacao)
      .field({ ...dados, rodada: '1' }).attach('cip', cip, 'cip.png').expect(200);
    await enviar(personal.token, aluno.email).expect(403);
    await revisar(2, '2031-06-01');
    await convite(personal.token, aluno.email);
    await operar('aceitar', aluno.token, atual).expect(200).expect(({ body }) => expect(body.estado).toBe('aceito'));
    expect(await prisma.revisaoCadastroProfissional.count({ where: { cadastroId: pedido.id } })).toBe(2);
  });

  it('bloqueia novos vínculos após revogação do piloto ou encerramento profissional e preserva o aceite anterior', async () => {
    const personal = await conta('revogacao-personal', 'personal');
    const aluno = await conta('revogacao-aluno');
    const outroAluno = await conta('revogacao-outro');
    const utilizado = await convite(personal.token, outroAluno.email);
    const { body: aceito } = await operar('aceitar', outroAluno.token, utilizado).expect(200);
    expect(aceito.estado).toBe('aceito');
    const pendente = await convite(personal.token, aluno.email);
    await http().delete(`${pilotoRoute}/equipe/${personal.id}`).auth(operadora.token, { type: 'bearer' }).expect(200);
    await enviar(personal.token, aluno.email).expect(403);
    await operar('aceitar', aluno.token, pendente).expect(200, { estado: 'personal-indisponivel' });

    await liberar(personal.id).expect(200);
    await http().delete(cadastroRoute).auth(personal.token, { type: 'bearer' }).expect(200);
    await enviar(personal.token, aluno.email).expect(403);
    await operar('aceitar', aluno.token, pendente).expect(200, { estado: 'personal-indisponivel' });
    await operar('aceitar', outroAluno.token, utilizado).expect(200, aceito);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id } })).toBe(1);
  });

  it('serializa o mesmo convite e convites do mesmo par, mantendo vínculos independentes', async () => {
    const personal = await conta('par-personal-a', 'personal');
    const outroPersonal = await conta('par-personal-b', 'personal');
    const aluno = await conta('par-aluno');
    const a = await convite(personal.token, aluno.email);
    const b = await convite(personal.token, aluno.email);
    const c = await convite(outroPersonal.token, aluno.email);
    const results = await Promise.all([a, a, b, c].map(async (token) => {
      const { body } = await operar('aceitar', aluno.token, token).expect(200);
      expect(body.estado).toBe('aceito');
      return body.vinculoId;
    }));
    expect(results.slice(0, 3)).toEqual(Array(3).fill(results[0]));
    expect(results[3]).not.toBe(results[0]);
    expect(await prisma.vinculoAcompanhamento.count({ where: { alunoId: aluno.id, encerradoEm: null } })).toBe(2);
    expect(await prisma.conviteAcompanhamento.count({ where: { vinculoId: results[0], aceitoEm: { not: null } } })).toBe(2);

    const data = { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() };
    await expect(prisma.vinculoAcompanhamento.create({ data })).rejects.toMatchObject({ code: 'P2002' });
    await expect(prisma.vinculoAcompanhamento.create({ data: { ...data, encerradoEm: new Date() } })).resolves.toBeDefined();
  });

  it('lê a confirmação do endereço atual no banco antes de conceder o vínculo', async () => {
    const personal = await conta('atualizado-personal', 'personal');
    const aluno = await conta('atualizado-aluno');
    const credential = await convite(personal.token, aluno.email);
    await prisma.user.update({ where: { id: aluno.id }, data: { email: address('outro-endereco') } });
    await operar('aceitar', aluno.token, credential).expect(200, { estado: 'conta-incorreta' });
    await prisma.user.update({ where: { id: aluno.id }, data: { email: aluno.email } });
    await operar('aceitar', aluno.token, credential).expect(200, { estado: 'confirmar-email' });
  });
});
