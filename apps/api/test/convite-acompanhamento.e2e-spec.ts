import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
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
import {
  FilaConviteAcompanhamentoService,
  RELOGIO_FILA_CONVITES,
  type RelogioFilaConvites,
} from '../src/convites-acompanhamento/fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { EmailVerificationMailer } from '../src/email-verification/email-verification.mailer';
import { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';
import { VinculoAcompanhamentoPolicy } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.policy';
import { VinculoAcompanhamentoService } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.service';

process.env.JWT_ACCESS_SECRET = 'convites-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const route = '/api/v1/convites-acompanhamento';
const cadastroRoute = '/api/v1/cadastro-profissional';
const pilotoRoute = '/api/v1/piloto-profissional';
const emailRoute = '/api/v1/account/email-verification';
const vinculosRoute = '/api/v1/vinculos-acompanhamento';
const prescricoesRoute = '/api/v1/prescricoes';
const prefix = `convite-${randomUUID()}`;
const address = (label: string) => `${prefix}-${label}@example.test`;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const dados = { nome: 'Personal de teste', numeroRegistro: '1234-G/SP', conselhoRegional: 'CREF4/SP' };
const cip = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');

function sinal<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolver, rejeitar) => { resolve = resolver; reject = rejeitar; });
  return { promise, resolve, reject };
}

describe('Convites de acompanhamento (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let operadora: { id: string; token: string };
  const relogioFila: RelogioFilaConvites = { agora: jest.fn().mockResolvedValue(new Date()) };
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
  const vinculos = (sessao: string, papel: string) => http().get(`${vinculosRoute}/${papel}`).auth(sessao, { type: 'bearer' });
  const encerrar = (sessao: string, papel: string, id: string) =>
    http().post(`${vinculosRoute}/${papel}/${id}/encerrar`).auth(sessao, { type: 'bearer' });

  async function conta(label: string, role: 'personal' | 'verificada' | 'pendente' = 'verificada') {
    const user = await prisma.user.create({
      data: {
        email: address(label),
        name: label,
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
    const [to, credential] = [...enviarConvite.mock.calls].reverse().find(([destinatario]) => destinatario === email)!;
    expect(to).toBe(email);
    expect(credential).toMatch(/^[a-f0-9]{64}$/);
    return credential;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
      .overrideProvider(EmailVerificationMailer).useValue({ send: enviarCodigo })
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .overrideProvider(RELOGIO_FILA_CONVITES).useValue(relogioFila)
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

  afterEach(async () => {
    jest.restoreAllMocks();
    if (prisma && operadora?.id) {
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix }, id: { not: operadora.id } } });
    }
  });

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

  it('serializa dois aceites concorrentes para a última vaga no PostgreSQL', async () => {
    const personal = await conta('capacidade-personal', 'personal');
    const alunos = await Promise.all([conta('capacidade-a'), conta('capacidade-b')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await prisma.vinculoAcompanhamento.create({
      data: { personalId: personal.id, alunoId: alunos[0].id, iniciadoEm: new Date(0), encerradoEm: new Date(1) },
    });
    const credenciais = [await convite(personal.token, alunos[0].email), await convite(personal.token, alunos[1].email)];
    const bloqueado = sinal<number>();
    const liberarAceites = sinal<void>();
    const bloqueio = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM cadastros_profissionais WHERE user_id = ${personal.id} FOR UPDATE`;
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      bloqueado.resolve(pid);
      await liberarAceites.promise;
    }, { timeout: 12_000 });
    void bloqueio.catch(bloqueado.reject);
    const pid = await bloqueado.promise;
    const aceites = Promise.all(alunos.map((aluno, i) => operar('aceitar', aluno.token, credenciais[i]).expect(200)));
    let concorrentes = 0;
    try {
      const limite = Date.now() + 4_000;
      while (concorrentes < 2 && Date.now() < limite) {
        [{ concorrentes }] = await prisma.$queryRaw<{ concorrentes: number }[]>`
          WITH RECURSIVE bloqueados(pid) AS (
            SELECT ${pid}::int
            UNION
            SELECT a.pid FROM pg_stat_activity a
            JOIN bloqueados b ON b.pid = ANY(pg_blocking_pids(a.pid))
          )
          SELECT (count(*) - 1)::int AS concorrentes FROM bloqueados`;
        if (concorrentes < 2) await esperar(20);
      }
    } finally {
      liberarAceites.resolve();
      await bloqueio;
    }
    const resultados = (await aceites).map(({ body }) => body);
    expect(concorrentes).toBe(2);
    expect(resultados.map(({ estado }) => estado).sort()).toEqual(['aceito', 'aguardando-vaga']);
    const vencedor = resultados.findIndex(({ estado }) => estado === 'aceito');
    const espera = resultados[1 - vencedor];
    expect(espera).toEqual({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    const ativos = { personalId: personal.id, encerradoEm: null };
    expect(await prisma.vinculoAcompanhamento.findMany({ where: ativos, select: { alunoId: true } }))
      .toEqual([{ alunoId: alunos[vencedor].id }]);
    const duplicado = await convite(personal.token, alunos[vencedor].email);
    await operar('aceitar', alunos[vencedor].token, duplicado).expect(200, resultados[vencedor]);
    expect(await prisma.vinculoAcompanhamento.count({ where: ativos })).toBe(1);
  });

  it('preserva a espera após as 72 horas e expira sete dias após o primeiro aceite', async () => {
    const personal = await conta('espera-personal', 'personal');
    const aluno = await conta('espera-aluno');
    const outraConta = await conta('espera-outra');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const token = await convite(personal.token, aluno.email);
    const vencido = await convite(personal.token, aluno.email);
    await prisma.conviteAcompanhamento.update({ where: { tokenHash: digest(vencido) }, data: { expiraEm: new Date(0) } });
    await operar('aceitar', aluno.token, vencido).expect(200, { estado: 'expirado' });

    const fila = app.get(FilaConviteAcompanhamentoService);
    jest.spyOn(fila, 'reconciliarPeloToken').mockRejectedValueOnce(new Error('falha pós-commit do gatilho'));
    const { body: espera } = await operar('aceitar', aluno.token, token).expect(200);
    expect(espera).toEqual({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    const where = { tokenHash: digest(token) };
    const registro = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where });
    const dia = 86_400_000;
    expect(registro).toMatchObject({ alunoAguardandoVagaId: aluno.id, aceitoEm: null, vinculoId: null });
    expect(Date.parse(espera.expiraEm) - registro.aceiteAguardandoVagaEm!.getTime()).toBe(7 * dia);
    await operar('aceitar', aluno.token, token).expect(200, espera);

    await prisma.user.update({ where: { id: aluno.id }, data: { email: address('espera-email-alterado') } });
    await prisma.user.update({ where: { id: outraConta.id }, data: { email: aluno.email } });
    await prisma.user.update({ where: { id: outraConta.id }, data: { emailVerifiedAt: new Date() } });
    await operar('consultar', outraConta.token, token).expect(200, { estado: 'conta-incorreta' });
    await operar('aceitar', outraConta.token, token).expect(200, { estado: 'conta-incorreta' });
    await prisma.user.update({ where: { id: outraConta.id }, data: { email: outraConta.email } });
    await prisma.user.update({ where: { id: aluno.id }, data: { email: aluno.email } });
    await prisma.user.update({ where: { id: aluno.id }, data: { emailVerifiedAt: new Date() } });

    const agora = Date.now();
    await prisma.conviteAcompanhamento.update({ where, data: {
      criadoEm: new Date(agora - 6 * dia), expiraEm: new Date(agora - 3 * dia),
      aceiteAguardandoVagaEm: new Date(agora - 4 * dia),
    } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const esperaMantida = { estado: 'aguardando-vaga', expiraEm: new Date(agora + 3 * dia).toISOString() };
    await operar('consultar', aluno.token, token).expect(200, esperaMantida);
    await operar('aceitar', aluno.token, token).expect(200, esperaMantida);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id } })).toBe(0);
    await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where })).toMatchObject({
      aceitoEm: expect.any(Date), alunoAguardandoVagaId: null, aceiteAguardandoVagaEm: null,
    });

    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const alunoExpiracao = await conta('expira-aluno');
    const segundo = await convite(personal.token, alunoExpiracao.email);
    await operar('aceitar', alunoExpiracao.token, segundo).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    });
    const segundoRegistro = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(segundo) } });
    await prisma.conviteAcompanhamento.update({ where: { id: segundoRegistro.id }, data: {
      expiraEm: new Date(agora + 8 * dia), aceiteAguardandoVagaEm: new Date(agora - 7 * dia),
    } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date(0) } });
    await app.get(PilotoProfissionalService).definirLiberacao(operadora.id, personal.id, false);
    await app.get(FilaConviteAcompanhamentoService).reconciliarPendente();
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(segundo) } }))
      .toMatchObject({ aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date('2099-12-31') } });
    await app.get(PilotoProfissionalService).definirLiberacao(operadora.id, personal.id, true);
    const novoToken = await convite(personal.token, aluno.email);
    const { body: ativado } = await operar('aceitar', aluno.token, novoToken).expect(200);
    expect(ativado).toEqual({ estado: 'aceito', vinculoId: expect.any(String) });
  });

  it('promove a espera FIFO ao encerrar, notifica as duas contas uma vez e tolera replay', async () => {
    const personal = await conta('fila-personal', 'personal');
    const alunos = await Promise.all([conta('fila-ativo'), conta('fila-a'), conta('fila-b')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokens[0]).expect(200);
    expect(ativo.estado).toBe('aceito');
    await operar('aceitar', alunos[1].token, tokens[1]).expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    await operar('aceitar', alunos[2].token, tokens[2]).expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));

    const instante = new Date(Date.now() - 60_000);
    await prisma.conviteAcompanhamento.updateMany({
      where: { personalId: personal.id, alunoAguardandoVagaId: { in: [alunos[1].id, alunos[2].id] } },
      data: { aceiteAguardandoVagaEm: instante },
    });
    const ordem = await prisma.conviteAcompanhamento.findMany({
      where: { personalId: personal.id, alunoAguardandoVagaId: { not: null } },
      orderBy: [{ aceiteAguardandoVagaEm: 'asc' }, { id: 'asc' }],
      select: { alunoAguardandoVagaId: true },
    });
    const proximo = ordem[0].alunoAguardandoVagaId!;
    const fila = app.get(FilaConviteAcompanhamentoService);
    await app.get(VinculoAcompanhamentoService).encerrar(alunos[0].id, 'aluno', ativo.vinculoId);
    const lockObtido = sinal<void>();
    const liberarLock = sinal<void>();
    const lockCapacidade = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${personal.id}, 0))`;
      lockObtido.resolve();
      await liberarLock.promise;
    }, { timeout: 12_000 });
    void lockCapacidade.catch(lockObtido.reject);
    await lockObtido.promise;
    const tentarPromover = fila.reconciliar(personal.id);
    await lockObtido.promise;
    try {
      await tentarPromover;
      expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(0);
    } finally {
      liberarLock.resolve();
      await lockCapacidade;
    }
    await fila.reconciliar(personal.id);

    const tokenPromovido = tokens[alunos.findIndex(({ id }) => id === proximo)];
    const promovido = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokenPromovido) } });
    expect(promovido).toMatchObject({ aceitoEm: expect.any(Date), vinculoId: expect.any(String) });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
    await http().get(`${route}/avisos`).expect(401);
    const avisosPersonal = await http().get(`${route}/avisos`).auth(personal.token, { type: 'bearer' }).expect(200).expect('Cache-Control', 'no-store');
    const alunoPromovido = alunos.find(({ id }) => id === proximo)!;
    const avisosAluno = await http().get(`${route}/avisos`).auth(alunoPromovido.token, { type: 'bearer' }).expect(200).expect('Cache-Control', 'no-store');
    const terceiro = await conta('fila-terceiro');
    await http().get(`${route}/avisos`).auth(terceiro.token, { type: 'bearer' }).expect(200, []);
    const vinculoPromovidoId = promovido.vinculoId!;
    expect(avisosPersonal.body).toEqual([expect.objectContaining({ evento: 'vinculo-promovido', eventoId: vinculoPromovidoId })]);
    expect(avisosAluno.body).toEqual([expect.objectContaining({ evento: 'vinculo-promovido', eventoId: vinculoPromovidoId })]);
    expect(avisosPersonal.text).not.toContain(alunoPromovido.email);
    expect(avisosAluno.text).not.toContain(personal.email);
    await fila.reconciliar(personal.id);
    await fila.reconciliar(personal.id);
    expect(await prisma.avisoConta.count({ where: { eventoId: vinculoPromovidoId } })).toBe(2);
  });

  it('preserva o encerramento confirmado quando o gatilho pós-commit falha e recupera no ciclo seguinte', async () => {
    const personal = await conta('commit-close-personal', 'personal');
    const alunos = await Promise.all([conta('commit-close-ativo'), conta('commit-close-espera')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokenAtivo = await convite(personal.token, alunos[0].email);
    const tokenEspera = await convite(personal.token, alunos[1].email);
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokenAtivo).expect(200);
    await operar('aceitar', alunos[1].token, tokenEspera).expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    const fila = app.get(FilaConviteAcompanhamentoService);
    (fila as unknown as { cursorPersonalId: string }).cursorPersonalId = personal.id.slice(0, -1);
    const gatilho = jest.spyOn(fila, 'reconciliar').mockRejectedValueOnce(new Error('falha pós-commit de encerramento'));

    const response = await encerrar(alunos[0].token, 'aluno', ativo.vinculoId).expect(200);
    expect(response.body).toMatchObject({ estado: 'encerrado', id: ativo.vinculoId });
    expect(await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: ativo.vinculoId } }))
      .toMatchObject({ encerradoEm: expect.any(Date), encerradoPorId: alunos[0].id });
    await encerrar(alunos[0].token, 'aluno', ativo.vinculoId).expect(200);
    expect(gatilho).toHaveBeenCalledTimes(1);

    await fila.reconciliarPendente();
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokenEspera) } }))
      .toMatchObject({ aceitoEm: expect.any(Date), aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
  });

  it('recupera a varredura em uma execução seguinte após falha da consulta inicial', async () => {
    const personal = await conta('scan-recover-personal', 'personal');
    const aluno = await conta('scan-recover-aluno');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const token = await convite(personal.token, aluno.email);
    await operar('aceitar', aluno.token, token).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });

    const fila = app.get(FilaConviteAcompanhamentoService);
    (fila as unknown as { cursorPersonalId: string }).cursorPersonalId = personal.id.slice(0, -1);
    jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('falha da consulta inicial'));
    await expect(fila.reconciliarPendente()).rejects.toThrow('falha da consulta inicial');
    await fila.reconciliarPendente();

    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(token) } }))
      .toMatchObject({ aceitoEm: expect.any(Date), aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
  });

  it('expira na igualdade de sete dias medida após adquirir os locks', async () => {
    const personal = await conta('fronteira-personal', 'personal');
    const aluno = await conta('fronteira-aluno');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const token = await convite(personal.token, aluno.email);
    await operar('aceitar', aluno.token, token).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    });
    const where = { tokenHash: digest(token) };
    const inicio = new Date(Date.now() - 4 * 86_400_000);
    const limite = new Date(inicio.getTime() + 7 * 86_400_000);
    await prisma.conviteAcompanhamento.update({ where, data: {
      criadoEm: new Date(inicio.getTime() - 86_400_000), expiraEm: new Date(limite.getTime() + 1),
      aceiteAguardandoVagaEm: inicio,
    } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const bloqueado = sinal<{ pid: number }>();
    const liberarPar = sinal<void>();
    const lockPar = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${personal.id}), hashtext(${aluno.id}))`;
      const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      bloqueado.resolve(backend);
      await liberarPar.promise;
    }, { timeout: 12_000 });
    void lockPar.catch(bloqueado.reject);
    const { pid } = await bloqueado.promise;
    const reconciliacao = app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    let aguardando = false;
    const deadline = Date.now() + 4_000;
    try {
      while (!aguardando && Date.now() < deadline) {
        [{ aguardando }] = await prisma.$queryRaw<{ aguardando: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))
          ) AS aguardando`;
        if (!aguardando) await esperar(20);
      }
      expect(aguardando).toBe(true);
      relogioFila.agora = jest.fn().mockResolvedValue(limite);
    } finally {
      liberarPar.resolve();
      await lockPar;
    }
    await reconciliacao;
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where }))
      .toMatchObject({ aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null, aceitoEm: null });
    relogioFila.agora = jest.fn().mockResolvedValue(new Date());
  });

  it('serializa encerramento, dois reconciliadores e novo aceite sem ultrapassar capacidade nem saltar FIFO', async () => {
    const personal = await conta('corrida-fila-personal', 'personal');
    const alunos = await Promise.all(['corrida-ativo', 'corrida-a', 'corrida-b', 'corrida-c'].map((nome) => conta(nome)));
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokens[0]).expect(200);
    await operar('aceitar', alunos[1].token, tokens[1]).expect(200);
    await operar('aceitar', alunos[2].token, tokens[2]).expect(200);
    await prisma.conviteAcompanhamento.updateMany({
      where: { personalId: personal.id, alunoAguardandoVagaId: { in: [alunos[1].id, alunos[2].id] } },
      data: { aceiteAguardandoVagaEm: new Date(Date.now() - 60_000) },
    });
    const filaInicial = await prisma.conviteAcompanhamento.findMany({
      where: { personalId: personal.id, alunoAguardandoVagaId: { not: null } },
      orderBy: [{ aceiteAguardandoVagaEm: 'asc' }, { id: 'asc' }], select: { alunoAguardandoVagaId: true },
    });
    const primeiro = filaInicial[0].alunoAguardandoVagaId!;
    const vinculoService = app.get(VinculoAcompanhamentoService);
    const fila = app.get(FilaConviteAcompanhamentoService);

    const entrandoNoBloqueio = sinal<void>();
    const liberarPrimeiro = sinal<void>();
    // Barrier inside the transaction that already holds the capacity lock, before it reads the occupancy.
    type TemVaga = (tx: unknown, personalId: string) => Promise<boolean>;
    const interno = fila as unknown as { temVaga: TemVaga };
    const temVagaOriginal = interno.temVaga.bind(fila);
    jest.spyOn(interno, 'temVaga').mockImplementationOnce(async (tx, personalId) => {
      entrandoNoBloqueio.resolve();
      await liberarPrimeiro.promise;
      return temVagaOriginal(tx, personalId);
    });
    const reconciliadorPrincipal = fila.reconciliar(personal.id);
    await entrandoNoBloqueio.promise;
    const fechamento = encerrar(alunos[0].token, 'aluno', ativo.vinculoId).then((response) => response);
    const reconciliadorContendido = fila.reconciliar(personal.id);
    const novoAceite = operar('aceitar', alunos[3].token, tokens[3]).then((response) => response);
    try {
      let bloqueados = 0;
      const limite = Date.now() + 4_000;
      while (bloqueados < 2 && Date.now() < limite) {
        [{ bloqueados }] = await prisma.$queryRaw<{ bloqueados: number }[]>`
          SELECT count(*)::int AS bloqueados FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0`;
        if (bloqueados < 2) await esperar(20);
      }
      expect(bloqueados).toBeGreaterThanOrEqual(2);
    } finally {
      liberarPrimeiro.resolve();
      const [_, __, responseFechamento, responseAceite] = await Promise.all([
        reconciliadorPrincipal, reconciliadorContendido, fechamento, novoAceite,
      ]);
      expect(responseFechamento.status).toBe(200);
      expect(responseFechamento.body).toMatchObject({ id: ativo.vinculoId, estado: 'encerrado' });
      expect(responseAceite.status).toBe(200);
    }
    await fila.reconciliar(personal.id);

    const vinculosAtivos = await prisma.vinculoAcompanhamento.findMany({
      where: { personalId: personal.id, encerradoEm: null }, select: { alunoId: true },
    });
    expect(vinculosAtivos.map(({ alunoId }) => alunoId)).toContain(primeiro);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
  });

  it('revalida o convite e a conta da espera, pulando o candidato inválido para o seguinte', async () => {
    const personal = await conta('revalida-fila-personal', 'personal');
    const alunos = await Promise.all(['revalida-ativo', 'revalida-invalido', 'revalida-elegivel'].map((nome) => conta(nome)));
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokens[0]).expect(200);
    await operar('aceitar', alunos[1].token, tokens[1]).expect(200);
    await operar('aceitar', alunos[2].token, tokens[2]).expect(200);
    const invalidId = (await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokens[1]) } })).id;
    await prisma.conviteAcompanhamento.update({ where: { id: invalidId }, data: { criadoEm: new Date(0) } });
    await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: alunos[1].id, iniciadoEm: new Date(0),
      encerradoEm: new Date(), encerradoPorId: personal.id,
    } });
    await app.get(VinculoAcompanhamentoService).encerrar(alunos[0].id, 'aluno', ativo.vinculoId);
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);

    const invalido = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: invalidId } });
    expect(invalido).toMatchObject({ aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null, vinculoId: null });
    expect(await prisma.vinculoAcompanhamento.findFirst({
      where: { personalId: personal.id, alunoId: alunos[2].id, encerradoEm: null },
    })).not.toBeNull();
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
  });

  it('revalida endereço corrente e confirmação durante a fila sem represar o candidato elegível seguinte', async () => {
    const personal = await conta('conta-fila-personal', 'personal');
    const alunos = await Promise.all(['fila-ativo', 'fila-email', 'fila-conf', 'fila-apto'].map((nome) => conta(nome)));
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokens[0]).expect(200);
    for (let i = 1; i < alunos.length; i++) {
      await operar('aceitar', alunos[i].token, tokens[i]).expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    }
    await prisma.user.update({ where: { id: alunos[1].id }, data: { email: address('email-novo') } });
    await prisma.user.update({ where: { id: alunos[2].id }, data: { emailVerifiedAt: null } });
    await app.get(VinculoAcompanhamentoService).encerrar(alunos[0].id, 'aluno', ativo.vinculoId);
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);

    for (const index of [1, 2]) {
      expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokens[index]) } }))
        .toMatchObject({ aceitoEm: null, aceiteAguardandoVagaEm: expect.any(Date), alunoAguardandoVagaId: alunos[index].id });
    }
    expect(await prisma.vinculoAcompanhamento.findFirst({
      where: { personalId: personal.id, alunoId: alunos[3].id, encerradoEm: null },
    })).not.toBeNull();
  });

  it('mantém a espera durante a perda de CREF e liberação, depois retoma quando ambas voltam', async () => {
    const personal = await conta('retoma-gate-personal', 'personal');
    const alunos = await Promise.all([conta('retoma-gate-a'), conta('retoma-gate-b')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    for (let i = 0; i < alunos.length; i++) {
      await operar('aceitar', alunos[i].token, tokens[i]).expect(200).expect(({ body }) => {
        expect(body.estado).toBe('aguardando-vaga');
      });
    }
    const fila = app.get(FilaConviteAcompanhamentoService);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: {
      limiteAlunosAtivos: 1, validadeCip: new Date(0),
    } });
    await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id, alunoAguardandoVagaId: { not: null } } })).toBe(2);

    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date('2099-12-31') } });
    const piloto = app.get(PilotoProfissionalService);
    await piloto.definirLiberacao(operadora.id, personal.id, false);
    await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id, alunoAguardandoVagaId: { not: null } } })).toBe(2);

    await piloto.definirLiberacao(operadora.id, personal.id, true);
    await fila.reconciliar(personal.id);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id, alunoAguardandoVagaId: { not: null } } })).toBe(1);
  });

  it('serializa aceitações acima do pool de uma conexão com pool_timeout curto', async () => {
    const personal = await conta('pool-personal', 'personal');
    const alunos = await Promise.all([conta('pool-ativo'), conta('pool-a'), conta('pool-b'), conta('pool-c')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    await operar('aceitar', alunos[0].token, tokens[0]).expect(200);

    const respostas = await Promise.all(alunos.slice(1).map((aluno, i) => operar('aceitar', aluno.token, tokens[i + 1]).expect(200)));

    expect(respostas.map(({ body }) => body.estado)).toEqual(['aguardando-vaga', 'aguardando-vaga', 'aguardando-vaga']);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
  });

  it('associa uma espera ao vínculo já ativo sem consumir outra vaga nem duplicar avisos', async () => {
    const personal = await conta('par-existente-personal', 'personal');
    const alunos = await Promise.all([conta('par-existente-a'), conta('par-existente-b')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokenAtivo = await convite(personal.token, alunos[0].email);
    const tokenFila = await convite(personal.token, alunos[1].email);
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokenAtivo).expect(200);
    await operar('aceitar', alunos[1].token, tokenFila).expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    const repetido = await convite(personal.token, alunos[0].email);
    await operar('aceitar', alunos[0].token, repetido).expect(200, ativo);

    const recuperavel = await convite(personal.token, alunos[0].email);
    const conviteRecuperavel = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(recuperavel) } });
    await prisma.conviteAcompanhamento.update({ where: { id: conviteRecuperavel.id }, data: {
      aceitoEm: null, vinculoId: null, aceiteAguardandoVagaEm: new Date(), alunoAguardandoVagaId: alunos[0].id,
    } });
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: conviteRecuperavel.id } }))
      .toMatchObject({ vinculoId: ativo.vinculoId, alunoAguardandoVagaId: null, aceiteAguardandoVagaEm: null });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
    expect(await prisma.avisoConta.count({ where: { destinatarioId: { in: [personal.id, alunos[0].id] }, eventoId: ativo.vinculoId } })).toBe(0);
  });

  it('revalida prazo e habilitação antes de associar espera em replay, preservando replay consumido', async () => {
    const personal = await conta('replay-wait-personal', 'personal');
    const aluno = await conta('replay-wait-aluno');
    const primeiro = await convite(personal.token, aluno.email);
    const { body: aceito } = await operar('aceitar', aluno.token, primeiro).expect(200);
    await operar('aceitar', aluno.token, primeiro).expect(200, aceito);

    const pendente = await convite(personal.token, aluno.email);
    const registro = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(pendente) } });
    await prisma.conviteAcompanhamento.update({ where: { id: registro.id }, data: {
      aceitoEm: null, vinculoId: null, aceiteAguardandoVagaEm: new Date(), alunoAguardandoVagaId: aluno.id,
    } });
    const piloto = app.get(PilotoProfissionalService);
    await piloto.definirLiberacao(operadora.id, personal.id, false);
    await operar('aceitar', aluno.token, pendente).expect(200, { estado: 'personal-indisponivel' });
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: registro.id } }))
      .toMatchObject({ vinculoId: null, aceiteAguardandoVagaEm: expect.any(Date) });

    await piloto.definirLiberacao(operadora.id, personal.id, true);
    await prisma.conviteAcompanhamento.update({ where: { id: registro.id }, data: {
      aceiteAguardandoVagaEm: new Date(Date.now() - 8 * 86_400_000),
    } });
    await operar('aceitar', aluno.token, pendente).expect(200, { estado: 'expirado' });
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: registro.id } }))
      .toMatchObject({ vinculoId: null, aceiteAguardandoVagaEm: expect.any(Date) });
  });

  it('recupera esperas do par ativo em carteira cheia após interrupção entre commits sem repetir avisos', async () => {
    const personal = await conta('retoma-par-cheio-personal', 'personal');
    const alunos = await Promise.all([conta('retoma-par-cheio-ativo'), conta('retoma-par-cheio-aluno')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const antigo = await prisma.vinculoAcompanhamento.create({
      data: { personalId: personal.id, alunoId: alunos[0].id, iniciadoEm: new Date() },
    });
    const pendencias = await Promise.all([0, 1].map((indice) => prisma.conviteAcompanhamento.create({ data: {
      id: `fila-par-${randomUUID()}`, personalId: personal.id, email: alunos[1].email,
      tokenHash: digest(randomUUID()), criadoEm: new Date(), expiraEm: new Date(Date.now() + 86_400_000),
      aceiteAguardandoVagaEm: new Date(Date.now() + indice), alunoAguardandoVagaId: alunos[1].id,
    } })));
    const promovidoConvite = pendencias[0];
    const remanescente = pendencias[1];
    // Recreate the interrupted post-commit state: the former active pair has already closed.
    await prisma.vinculoAcompanhamento.update({ where: { id: antigo.id }, data: { encerradoEm: new Date() } });
    const fila = app.get(FilaConviteAcompanhamentoService);
    const interno = fila as unknown as { preencherVaga: (personalId: string) => Promise<string> };
    (fila as unknown as { cursorPersonalId: string }).cursorPersonalId = '';
    const preencherOriginal = interno.preencherVaga.bind(fila);
    jest.spyOn(interno, 'preencherVaga')
      .mockImplementationOnce(preencherOriginal)
      .mockRejectedValueOnce(new Error('interrupção após primeiro commit'));
    await fila.reconciliarPendente();
    const promovido = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: promovidoConvite.id } });
    const promovidoId = promovido.vinculoId!;
    for (let ciclo = 0; ciclo < 3; ciclo++) await fila.reconciliarPendente();
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: remanescente.id } }))
      .toMatchObject({ vinculoId: promovidoId, aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(1);
    expect(await prisma.avisoConta.count({ where: { eventoId: promovidoId } })).toBe(2);
  });

  it('avança além de cem candidaturas inelegíveis e prioriza quem recupera elegibilidade', async () => {
    const personal = await conta('pagina-fila-personal', 'personal');
    const aluno = await conta('pagina-fila-aluno');
    const agora = Date.now();
    const candidaturas = Array.from({ length: 101 }, (_, index) => ({
      id: `pagina-${prefix}-${String(index).padStart(3, '0')}`,
      conviteId: `pagina-convite-${prefix}-${String(index).padStart(3, '0')}`,
      email: address(`pagina-${index}`),
      tokenHash: createHash('sha256').update(`pagina-token-${prefix}-${index}`).digest('hex'),
      index,
    }));
    await prisma.user.createMany({ data: candidaturas.map(({ id, email, index }) => ({
      id, email, name: `pessoa ${index}`, password: randomUUID(), emailVerifiedAt: index === 100 ? new Date() : null,
    })) });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await prisma.conviteAcompanhamento.createMany({ data: candidaturas.map(({ id, conviteId, tokenHash, index, email }) => ({
      id: conviteId, personalId: personal.id, email, tokenHash,
      criadoEm: new Date(agora - 2 * 86_400_000), expiraEm: new Date(agora + 86_400_000),
      aceiteAguardandoVagaEm: new Date(agora - 86_400_000 + index), alunoAguardandoVagaId: id,
    })) });
    const fila = app.get(FilaConviteAcompanhamentoService);

    await fila.reconciliar(personal.id);
    const cauda = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: candidaturas[100].conviteId } });
    expect(cauda.vinculoId).not.toBeNull();

    await prisma.vinculoAcompanhamento.update({ where: { id: cauda.vinculoId! }, data: { encerradoEm: new Date() } });
    await prisma.user.update({ where: { id: candidaturas[0].id }, data: { emailVerifiedAt: new Date() } });
    for (let ciclo = 0; ciclo < 3; ciclo++) await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: candidaturas[0].conviteId } }))
      .toMatchObject({ vinculoId: expect.any(String), alunoAguardandoVagaId: null });
  });

  it('limpa esperas em 168 horas absolutas atravessando a mudança de horário de verão', async () => {
    const [duracoes] = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
      return tx.$queryRaw<{ absoluto: Date; calendario: Date }[]>`
        SELECT TIMESTAMPTZ '2026-03-07 12:00:00 America/New_York' + interval '168 hours' AS absoluto,
               TIMESTAMPTZ '2026-03-07 12:00:00 America/New_York' + interval '7 days' AS calendario`;
    });
    expect(duracoes.calendario.getTime() - duracoes.absoluto.getTime()).toBe(-60 * 60 * 1000);
    const personal = await conta('dst-clean-personal', 'personal');
    const aluno = await conta('dst-clean-aluno');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    const token = await convite(personal.token, aluno.email);
    await operar('aceitar', aluno.token, token).expect(200);
    const registro = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(token) } });
    await prisma.$executeRaw`UPDATE convites_acompanhamento SET aceite_aguardando_vaga_em = clock_timestamp() - interval '168 hours' WHERE id = ${registro.id}`;
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: registro.id } }))
      .toMatchObject({ aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
  });

  it('compara emissão e encerramento no PostgreSQL nos dois lados do mesmo milissegundo', async () => {
    const personal = await conta('micros-personal', 'personal');
    const alunos = await Promise.all([conta('micros-ativo'), conta('micros-anterior'), conta('micros-posterior')]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const tokenAtivo = await convite(personal.token, alunos[0].email);
    const tokenAnterior = await convite(personal.token, alunos[0].email);
    const { body: { vinculoId } } = await operar('aceitar', alunos[0].token, tokenAtivo).expect(200);
    await app.get(VinculoAcompanhamentoService).encerrar(alunos[0].id, 'aluno', vinculoId);
    const [{ encerradoEm }] = await prisma.$queryRaw<{ encerradoEm: string }[]>`
      SELECT encerrado_em::text AS "encerradoEm" FROM vinculos_acompanhamento WHERE id = ${vinculoId}`;
    const tokenPosterior = await convite(personal.token, alunos[0].email);
    const anterior = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokenAnterior) } });
    const posterior = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokenPosterior) } });
    await prisma.$executeRaw`UPDATE convites_acompanhamento SET criado_em = ${encerradoEm}::timestamptz - interval '750 microseconds' WHERE id = ${anterior.id}`;
    await prisma.$executeRaw`UPDATE convites_acompanhamento SET criado_em = ${encerradoEm}::timestamptz + interval '750 microseconds' WHERE id = ${posterior.id}`;
    const [{ anteriorAoEncerramento }] = await prisma.$queryRaw<{ anteriorAoEncerramento: boolean }[]>`
      SELECT v.encerrado_em >= c.criado_em AS "anteriorAoEncerramento"
      FROM vinculos_acompanhamento v JOIN convites_acompanhamento c ON c.id = ${anterior.id}
      WHERE v.id = ${vinculoId}`;
    expect(anteriorAoEncerramento).toBe(true);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 0 } });
    await operar('aceitar', alunos[0].token, tokenAnterior).expect(200, { estado: 'invalido' });
    await operar('aceitar', alunos[0].token, tokenPosterior).expect(200).expect(({ body }) => {
      expect(body.estado).toBe('aguardando-vaga');
    });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: posterior.id } }))
      .toMatchObject({ vinculoId: expect.any(String), aceiteAguardandoVagaEm: null });
  });

  it('avança a varredura em lotes limitados apesar de cem carteiras sem liberação', async () => {
    const fila = app.get(FilaConviteAcompanhamentoService);
    for (let ciclo = 0; ciclo < 10; ciclo++) {
      await fila.reconciliarPendente();
      if ((fila as unknown as { cursorPersonalId: string }).cursorPersonalId === '') break;
    }
    (fila as unknown as { cursorPersonalId: string }).cursorPersonalId = '';
    const alunoFila = await conta('varredura-aluno');
    const agora = Date.now();
    const indisponiveis = Array.from({ length: 100 }, (_, indice) => {
      const suffix = String(indice).padStart(3, '0');
      return {
        id: `a-indisponivel-${prefix}-${suffix}`,
        email: address(`indisponivel-${suffix}`),
        cadastroId: `cadastro-indisponivel-${prefix}-${suffix}`,
        inviteId: `convite-indisponivel-${prefix}-${suffix}`,
        tokenHash: createHash('sha256').update(`token-indisponivel-${prefix}-${suffix}`).digest('hex'),
      };
    });
    const elegivel = {
      id: `z-elegivel-${prefix}`, email: address('elegivel'), cadastroId: `cadastro-elegivel-${prefix}`,
      inviteId: `convite-elegivel-${prefix}`,
      tokenHash: createHash('sha256').update(`token-elegivel-${prefix}`).digest('hex'),
    };
    const pessoas = [...indisponiveis, elegivel];
    await prisma.user.createMany({ data: pessoas.map(({ id, email }) => ({
      id, email, name: id, password: randomUUID(), emailVerifiedAt: new Date(),
    })) });
    await prisma.cadastroProfissional.createMany({ data: pessoas.map(({ id, cadastroId }) => ({
      id: cadastroId, userId: id, nome: id, numeroRegistro: '1', conselhoRegional: 'CREF',
      estado: 'APROVADO', solicitadoEm: new Date(), revisadoEm: new Date(), revisorId: 'fixture-reviewer',
      aprovadoEm: new Date(), validadeCip: new Date('2099-12-31'), limiteAlunosAtivos: 1,
    })) });
    await prisma.conviteAcompanhamento.createMany({ data: pessoas.map(({ id, inviteId, tokenHash }) => ({
      id: inviteId, personalId: id, email: alunoFila.email, tokenHash,
      criadoEm: new Date(agora - 2 * 86_400_000), expiraEm: new Date(agora + 86_400_000),
      aceiteAguardandoVagaEm: new Date(agora - 86_400_000), alunoAguardandoVagaId: alunoFila.id,
    })) });
    await prisma.liberacaoPilotoProfissional.create({ data: {
      userId: elegivel.id, concedidoPor: 'fixture-reviewer', concedidoEm: new Date(),
    } });

    await fila.reconciliarPendente();
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: elegivel.inviteId } }))
      .toMatchObject({ aceiteAguardandoVagaEm: expect.any(Date), vinculoId: null });
    let promovido = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: elegivel.inviteId } });
    for (let ciclo = 0; ciclo < 10 && promovido.vinculoId === null; ciclo++) {
      await fila.reconciliarPendente();
      promovido = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: elegivel.inviteId } });
    }
    expect(promovido).toMatchObject({ aceiteAguardandoVagaEm: null, vinculoId: expect.any(String) });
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

  it('consulta e encerra pelo papel correto, preservando o registro e o acesso do outro personal', async () => {
    const personal = await conta('encerrar-personal', 'personal');
    const outroPersonal = await conta('encerrar-outro-personal', 'personal');
    const aluno = await conta('encerrar-aluno');
    const convitePrincipal = await convite(personal.token, aluno.email);
    const outroConvite = await convite(outroPersonal.token, aluno.email);
    const { body: { vinculoId } } = await operar('aceitar', aluno.token, convitePrincipal).expect(200);
    const { body: { vinculoId: outroId } } = await operar('aceitar', aluno.token, outroConvite).expect(200);
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const encerrarPath = `${vinculosRoute}/{papel}/{id}/encerrar`;
    expect(paths[encerrarPath].post?.security).toEqual([{ bearer: [] }]);
    expect(components?.schemas?.RegistroVinculoDto).toMatchObject({
      required: ['id', 'papel', 'nome', 'estado', 'iniciadoEm', 'encerradoEm', 'encerradoPor'],
      properties: { papel: { enum: ['aluno', 'personal'] }, encerradoEm: { nullable: true } },
    });

    await http().get(`${vinculosRoute}/personal`).expect(401);
    await http().post(`${vinculosRoute}/aluno/${vinculoId}/encerrar`).expect(401);
    await vinculos(aluno.token, 'observador').expect(400);
    await encerrar(aluno.token, 'aluno', 'id-invalido').expect(400);
    await vinculos(aluno.token, 'personal').expect(200, []);
    await vinculos(personal.token, 'aluno').expect(200, []);
    await encerrar(aluno.token, 'personal', vinculoId).expect(404);
    await encerrar(personal.token, 'aluno', vinculoId).expect(404);
    await encerrar(outroPersonal.token, 'personal', vinculoId).expect(404);

    const { body: [ativo] } = await vinculos(personal.token, 'personal').expect(200).expect('Cache-Control', 'no-store');
    expect(ativo).toEqual({
      id: vinculoId, papel: 'personal', nome: aluno.name, estado: 'ativo',
      iniciadoEm: expect.any(String), encerradoEm: null, encerradoPor: null,
    });
    const { body: encerrado } = await encerrar(aluno.token, 'aluno', vinculoId).expect(200).expect('Cache-Control', 'no-store');
    expect(encerrado).toEqual({
      ...ativo, papel: 'aluno', nome: personal.name, estado: 'encerrado', encerradoEm: expect.any(String), encerradoPor: 'aluno',
    });
    const { encerradoEm, encerradoPorId } = await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculoId } });
    expect(encerradoPorId).toBe(aluno.id);
    expect(encerradoEm?.toISOString()).toBe(encerrado.encerradoEm);
    await prisma.user.update({ where: { id: aluno.id }, data: { name: 'Nome alterado depois' } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { nome: 'Outro nome profissional' } });
    await vinculos(personal.token, 'personal').expect(200, [{ ...encerrado, papel: 'personal', nome: aluno.name }]);
    await vinculos(aluno.token, 'aluno').expect(200).expect(({ body }) => {
      expect(body).toEqual([expect.objectContaining({ id: outroId, estado: 'ativo' }), encerrado]);
    });

    const policy = app.get(VinculoAcompanhamentoPolicy);
    const consultar = (personalId: string, id: string) =>
      prisma.$transaction((tx) => policy.exigirAcompanhamentoDoPersonal(tx, personalId, id, 'consulta'));
    await expect(consultar(personal.id, vinculoId)).rejects.toMatchObject({ status: 404 });
    await expect(consultar(outroPersonal.id, vinculoId)).rejects.toMatchObject({ status: 404 });
    await expect(consultar(outroPersonal.id, outroId)).resolves.toEqual({ personalId: outroPersonal.id, alunoId: aluno.id });
  });

  it('preserva a primeira autoria entre encerramentos simultâneos e aceita novo convite somente no novo vínculo', async () => {
    const personal = await conta('retorno-personal', 'personal');
    const aluno = await conta('retorno-aluno');
    const consumido = await convite(personal.token, aluno.email);
    const pendente = await convite(personal.token, aluno.email);
    const intercalado = await convite(personal.token, aluno.email);
    const { body: { vinculoId } } = await operar('aceitar', aluno.token, consumido).expect(200);

    const [porAluno, porPersonal, aceite] = await Promise.all([
      encerrar(aluno.token, 'aluno', vinculoId).expect(200),
      encerrar(personal.token, 'personal', vinculoId).expect(200),
      operar('aceitar', aluno.token, intercalado).expect(200),
    ]);
    expect(porAluno.body.encerradoEm).toEqual(expect.any(String));
    expect(['aluno', 'personal']).toContain(porAluno.body.encerradoPor);
    expect(porAluno.body.encerradoPor).toBe(porPersonal.body.encerradoPor);
    expect(porAluno.body.encerradoEm).toBe(porPersonal.body.encerradoEm);
    const vinculo = await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculoId } });
    expect(vinculo.encerradoPorId).toBe(porAluno.body.encerradoPor === 'aluno' ? aluno.id : personal.id);
    expect([{ estado: 'invalido' }, { estado: 'aceito', vinculoId }]).toContainEqual(aceite.body);
    await operar('consultar', aluno.token, pendente).expect(200, { estado: 'invalido' });
    await operar('aceitar', aluno.token, pendente).expect(200, { estado: 'invalido' });

    const novo = await convite(personal.token, aluno.email);
    const resultadoAnterior = { estado: 'vinculo-encerrado', vinculoId };
    const [resultadoNovo] = await Promise.all([
      operar('aceitar', aluno.token, novo).expect(200),
      operar('aceitar', aluno.token, consumido).expect(200, resultadoAnterior),
      encerrar(personal.token, 'personal', vinculoId).expect(200, porPersonal.body),
    ]);
    expect(resultadoNovo.body).toEqual({ estado: 'aceito', vinculoId: expect.any(String) });
    expect(resultadoNovo.body.vinculoId).not.toBe(vinculoId);
    await operar('consultar', aluno.token, consumido).expect(200, resultadoAnterior);
    await operar('aceitar', aluno.token, novo).expect(200, resultadoNovo.body);
    const par = { personalId: personal.id, alunoId: aluno.id };
    expect(await prisma.vinculoAcompanhamento.count({ where: par })).toBe(2);
    expect(await prisma.vinculoAcompanhamento.count({ where: { ...par, encerradoEm: null } })).toBe(1);
    const auditoria = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(consumido) } });
    expect(auditoria).toMatchObject({ vinculoId, aceitoEm: expect.any(Date) });
  });

  it('distingue consulta e atendimento no modo de consulta e permite encerrar após perder a habilitação', async () => {
    const personal = await conta('consulta-personal', 'personal');
    const aluno = await conta('consulta-aluno');
    const segundoAluno = await conta('consulta-aluno-2');
    const conviteAluno = await convite(personal.token, aluno.email);
    const conviteSegundoAluno = await convite(personal.token, segundoAluno.email);
    const { body: primeiro } = await operar('aceitar', aluno.token, conviteAluno).expect(200);
    const { body: segundo } = await operar('aceitar', segundoAluno.token, conviteSegundoAluno).expect(200);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date('2020-01-01') } });

    const policy = app.get(VinculoAcompanhamentoPolicy);
    const exigir = (vinculoId: string, operacao: 'consulta' | 'atendimento') =>
      prisma.$transaction((tx) => policy.exigirAcompanhamentoDoPersonal(tx, personal.id, vinculoId, operacao));
    await expect(exigir(primeiro.vinculoId, 'consulta')).resolves.toMatchObject({ alunoId: aluno.id });
    await expect(exigir(primeiro.vinculoId, 'atendimento')).rejects.toMatchObject({ status: 403 });
    await encerrar(personal.token, 'personal', primeiro.vinculoId).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ estado: 'encerrado', encerradoPor: 'personal' });
    });
    await http().delete(`${pilotoRoute}/equipe/${personal.id}`).auth(operadora.token, { type: 'bearer' }).expect(200);
    await expect(exigir(segundo.vinculoId, 'consulta')).rejects.toMatchObject({ status: 403 });
    await vinculos(personal.token, 'personal').expect(200);
    await encerrar(personal.token, 'personal', segundo.vinculoId).expect(200);
  });

  it('preserva ficha e sessão do aluno sem restaurar acesso profissional ao aceitar outro convite', async () => {
    const personal = await conta('ficha-personal', 'personal');
    const outro = await conta('ficha-outro-personal', 'personal');
    const aluno = await conta('ficha-aluno');
    const usado = await convite(personal.token, aluno.email);
    const antigo = await convite(personal.token, aluno.email);
    const segundo = await convite(outro.token, aluno.email);
    const { body: { vinculoId } } = await operar('aceitar', aluno.token, usado).expect(200);
    const { body: { vinculoId: outroId } } = await operar('aceitar', aluno.token, segundo).expect(200);
    const exercicioId = randomUUID();
    const timestamp = new Date().toISOString();
    await prisma.exercise.create({ data: {
      id: exercicioId, name: 'Exercício sintético', normalizedName: `exercicio-${exercicioId}`,
      category: 'Teste', groupMuscle: 'Teste', isCustom: false, createdAt: timestamp, updatedAt: timestamp,
    } });
    const caminho = (sufixo: string) => `${prescricoesRoute}${sufixo}`;
    const get = (token: string, sufixo: string) => http().get(caminho(sufixo)).auth(token, { type: 'bearer' });
    const post = (token: string, sufixo: string, body: object) =>
      http().post(caminho(sufixo)).auth(token, { type: 'bearer' }).send(body);
    const publicar = (token: string, id = vinculoId) =>
      post(token, '', { id: randomUUID(), vinculoId: id, nome: 'Ficha sintética', exercicioIds: [exercicioId] });

    try {
      const { body: ficha } = await publicar(personal.token).expect(200);
      const fichaPath = `/${ficha.id}`;
      const sessoes = `${fichaPath}/sessoes`;
      const sessaoId = randomUUID();
      const registros = [{ exercicioId, repeticoes: 10, cargaKg: 5 }];
      await get(aluno.token, fichaPath).expect(200, ficha);
      await post(aluno.token, sessoes, { id: sessaoId }).expect(200);
      const { body: sessao } = await post(aluno.token, `/sessoes/${sessaoId}/concluir`, { registros }).expect(200);
      expect(sessao).toMatchObject({ id: sessaoId, ficha, registros });
      expect(ficha).toMatchObject({ vinculoId, versao: 1, autor: { id: personal.id, nome: personal.name } });
      await get(personal.token, sessoes).expect(200, [sessao]);
      await get(outro.token, `/vinculos/${vinculoId}`).expect(404);
      await get(outro.token, fichaPath).expect(404);
      await get(outro.token, sessoes).expect(404);

      await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date('2000-01-01') } });
      await get(personal.token, '/vinculos-publicaveis').expect(200, []);
      await publicar(personal.token).expect(403);
      await get(personal.token, fichaPath).expect(200, ficha);
      await get(personal.token, sessoes).expect(200, [sessao]);
      await http().delete(`${pilotoRoute}/equipe/${personal.id}`).auth(operadora.token, { type: 'bearer' }).expect(200);
      await get(personal.token, `/vinculos/${vinculoId}`).expect(403);
      await get(personal.token, fichaPath).expect(404);
      await get(personal.token, sessoes).expect(404);
      await get(aluno.token, sessoes).expect(200, [sessao]);
      await prisma.cadastroProfissional.update({
        where: { userId: personal.id }, data: { nome: 'Nome profissional atualizado', validadeCip: new Date('2099-12-31') },
      });
      await liberar(personal.id).expect(200);
      await get(personal.token, sessoes).expect(200, [sessao]);

      const emAndamento = randomUUID();
      await post(aluno.token, sessoes, { id: emAndamento }).expect(200);
      const { body: encerrado } = await encerrar(aluno.token, 'aluno', vinculoId).expect(200);
      await vinculos(personal.token, 'personal').expect(200, [{
        ...encerrado, papel: 'personal', nome: aluno.name,
      }]);
      await publicar(personal.token).expect(404);
      await get(personal.token, '/vinculos-publicaveis').expect(200, []);
      await get(personal.token, `/vinculos/${vinculoId}`).expect(404);
      await get(personal.token, fichaPath).expect(404);
      await get(personal.token, sessoes).expect(404);
      await get(aluno.token, '').expect(200, [ficha]);
      const { body: concluida } = await post(aluno.token, `/sessoes/${emAndamento}/concluir`, { registros }).expect(200);
      expect(concluida).toMatchObject({ id: emAndamento, ficha, registros });
      await get(aluno.token, sessoes).expect(200, [concluida, sessao]);
      await publicar(outro.token, outroId).expect(200);
      await get(outro.token, sessoes).expect(404);

      await operar('aceitar', aluno.token, antigo).expect(200, { estado: 'invalido' });
      await operar('aceitar', aluno.token, usado).expect(200, { estado: 'vinculo-encerrado', vinculoId });
      const novo = await convite(personal.token, aluno.email);
      const { body: retomado } = await operar('aceitar', aluno.token, novo).expect(200);
      expect(retomado).toEqual({ estado: 'aceito', vinculoId: expect.any(String) });
      expect(retomado.vinculoId).not.toBe(vinculoId);
      await get(personal.token, `/vinculos/${retomado.vinculoId}`).expect(200, []);
      await get(personal.token, fichaPath).expect(404);
      await get(personal.token, sessoes).expect(404);
      await publicar(personal.token, retomado.vinculoId).expect(200);
      await get(aluno.token, sessoes).expect(200, [concluida, sessao]);
    } finally {
      await prisma.exercise.delete({ where: { id: exercicioId } });
    }
  });

  it('faz o encerramento esperar pela operação profissional que passou pelo gate transacional', async () => {
    const personal = await conta('lock-personal', 'personal');
    const aluno = await conta('lock-aluno');
    const token = await convite(personal.token, aluno.email);
    const { body: { vinculoId } } = await operar('aceitar', aluno.token, token).expect(200);
    const policy = app.get(VinculoAcompanhamentoPolicy);
    const bloqueado = sinal<number>();
    const liberarGate = sinal<void>();
    const atendimento = prisma.$transaction(async (tx) => {
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await policy.exigirAcompanhamentoDoPersonal(tx, personal.id, vinculoId, 'atendimento');
      bloqueado.resolve(pid);
      await liberarGate.promise;
      return tx.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculoId } });
    }, { isolationLevel: 'ReadCommitted', timeout: 12_000 });
    void atendimento.catch(bloqueado.reject);

    const pid = await bloqueado.promise;
    const fechamento = encerrar(aluno.token, 'aluno', vinculoId).then((result) => result);
    try {
      let aguardando = false;
      const limite = Date.now() + 4_000;
      while (!aguardando && Date.now() < limite) {
        [{ aguardando }] = await prisma.$queryRaw<{ aguardando: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))
          ) AS aguardando`;
        if (!aguardando) await esperar(20);
      }
      expect(aguardando).toBe(true);
    } finally {
      liberarGate.resolve();
      const [registroLido, response] = await Promise.all([atendimento, fechamento]);
      expect(registroLido.encerradoEm).toBeNull();
      expect(response.status).toBe(200);
      expect(response.body.estado).toBe('encerrado');
    }
    await expect(prisma.$transaction((tx) =>
      policy.exigirAcompanhamentoDoPersonal(tx, personal.id, vinculoId, 'atendimento'),
    )).rejects.toMatchObject({ status: 404 });
  });
  it('decide a vaga sob o lock de capacidade e nunca promove o segundo quando ela abre após o primeiro sem-vaga', async () => {
    const personal = await conta('fifo-janela-personal', 'personal');
    const alunos = await Promise.all(['fifo-janela-ativo', 'fifo-janela-par', 'fifo-janela-a', 'fifo-janela-b'].map((nome) => conta(nome)));
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 2 } });
    const tokens: string[] = [];
    for (const aluno of alunos) tokens.push(await convite(personal.token, aluno.email));
    const { body: ativo } = await operar('aceitar', alunos[0].token, tokens[0]).expect(200);
    const { body: par } = await operar('aceitar', alunos[1].token, tokens[1]).expect(200);
    for (const indice of [2, 3]) {
      await operar('aceitar', alunos[indice].token, tokens[indice]).expect(200).expect(({ body }) => {
        expect(body.estado).toBe('aguardando-vaga');
      });
    }
    // A later wait of a pair that is already active: attachable even with the portfolio full.
    const tokenPar = await convite(personal.token, alunos[1].email);
    const espera = await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { tokenHash: digest(tokenPar) } });
    await prisma.conviteAcompanhamento.update({ where: { id: espera.id }, data: {
      aceiteAguardandoVagaEm: new Date(), alunoAguardandoVagaId: alunos[1].id,
    } });
    const pendentes = await prisma.conviteAcompanhamento.findMany({
      where: { personalId: personal.id, alunoAguardandoVagaId: { in: [alunos[2].id, alunos[3].id] } },
      orderBy: [{ aceiteAguardandoVagaEm: 'asc' }, { id: 'asc' }], select: { id: true, alunoAguardandoVagaId: true },
    });
    const fila = app.get(FilaConviteAcompanhamentoService);
    type Resultado = 'processado' | 'promovido' | 'concorrido' | 'sem-vaga' | 'vazia' | 'indisponivel';
    const interno = fila as unknown as { preencherVaga: (personalId: string) => Promise<Resultado> };
    const original = interno.preencherVaga.bind(fila);
    const decisoes: Resultado[] = [];
    // Deterministic window: the slot opens right after the transaction that answered `sem-vaga` commits.
    const preencher = jest.spyOn(interno, 'preencherVaga').mockImplementation(async (personalId) => {
      const resultado = await original(personalId);
      decisoes.push(resultado);
      if (decisoes.length === 1 && resultado === 'sem-vaga') {
        await prisma.vinculoAcompanhamento.update({ where: { id: ativo.vinculoId }, data: { encerradoEm: new Date() } });
      }
      return resultado;
    });

    await fila.reconciliar(personal.id);
    expect(decisoes).toEqual(['sem-vaga']);
    expect(await prisma.vinculoAcompanhamento.findMany({
      where: { personalId: personal.id, encerradoEm: null }, select: { id: true },
    })).toEqual([{ id: par.vinculoId }]);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: espera.id } }))
      .toMatchObject({ vinculoId: par.vinculoId, aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
    for (const { id, alunoAguardandoVagaId } of pendentes) {
      expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id } }))
        .toMatchObject({ vinculoId: null, alunoAguardandoVagaId });
    }

    await fila.reconciliar(personal.id);
    expect(preencher).toHaveBeenCalledTimes(3);
    expect(decisoes).toEqual(['sem-vaga', 'promovido', 'sem-vaga']);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: pendentes[0].id } }))
      .toMatchObject({ vinculoId: expect.any(String), alunoAguardandoVagaId: null });
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: pendentes[1].id } }))
      .toMatchObject({ vinculoId: null, alunoAguardandoVagaId: pendentes[1].alunoAguardandoVagaId });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(2);
    expect(await prisma.avisoConta.count({ where: { eventoId: par.vinculoId } })).toBe(0);
  });

  it('recupera a associação 101 em carteira cheia após quatro ciclos sem repetir avisos', async () => {
    const personal = await conta('associacao-101-personal', 'personal');
    const agora = Date.now();
    const alunos = Array.from({ length: 102 }, (_, index) => ({
      id: `associacao-101-${prefix}-${String(index).padStart(3, '0')}`,
      email: address(`associacao-101-${index}`),
    }));
    await prisma.user.createMany({ data: alunos.map(({ id, email }) => ({
      id, email, name: id, password: randomUUID(), emailVerifiedAt: new Date(),
    })) });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 2 } });
    const ativoExtra = await prisma.user.create({ data: {
      email: address('associacao-101-extra'), name: 'extra', password: randomUUID(), emailVerifiedAt: new Date(),
    } });
    const vinculoExtra = await prisma.vinculoAcompanhamento.create({
      data: { personalId: personal.id, alunoId: ativoExtra.id, iniciadoEm: new Date() },
    });
    const vinculoCauda = await prisma.vinculoAcompanhamento.create({
      data: { personalId: personal.id, alunoId: alunos[100].id, iniciadoEm: new Date() },
    });
    await prisma.avisoConta.createMany({ data: [personal.id, alunos[100].id].map((destinatarioId) => ({
      destinatarioId, evento: 'vinculo-promovido', eventoId: vinculoCauda.id,
    })) });
    const convites = alunos.slice(0, 101).map(({ id, email }, index) => ({
      id: `associacao-101-convite-${prefix}-${String(index).padStart(3, '0')}`,
      personalId: personal.id, email, tokenHash: digest(`associacao-101-token-${prefix}-${index}`),
      criadoEm: new Date(agora - 2 * 86_400_000), expiraEm: new Date(agora + 86_400_000),
      aceiteAguardandoVagaEm: new Date(agora - 86_400_000 + index), alunoAguardandoVagaId: id,
    }));
    await prisma.conviteAcompanhamento.createMany({ data: convites });
    const esperaCauda = convites[100];
    const fila = app.get(FilaConviteAcompanhamentoService);

    // Four automatic sweeps, wherever the personal cursor of the singleton happens to be.
    for (let ciclo = 0; ciclo < 4; ciclo++) await fila.reconciliarPendente();

    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: esperaCauda.id } }))
      .toMatchObject({ vinculoId: vinculoCauda.id, aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(2);
    expect(await prisma.conviteAcompanhamento.count({
      where: { personalId: personal.id, aceiteAguardandoVagaEm: { not: null }, vinculoId: null },
    })).toBe(100);
    expect(await prisma.avisoConta.count({ where: { eventoId: vinculoCauda.id } })).toBe(2);
    expect(await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculoExtra.id } })).toMatchObject({ encerradoEm: null });
  });

  it('reconsidera o candidato mais antigo que recupera a confirmação entre duas passagens', async () => {
    const personal = await conta('reconsidera-pagina-personal', 'personal');
    const agora = Date.now();
    const candidatos = Array.from({ length: 101 }, (_, index) => ({
      id: `reconsidera-${prefix}-${String(index).padStart(3, '0')}`,
      conviteId: `reconsidera-convite-${prefix}-${String(index).padStart(3, '0')}`,
      email: address(`reconsidera-${index}`), index,
    }));
    await prisma.user.createMany({ data: candidatos.map(({ id, email }) => ({
      id, email, name: id, password: randomUUID(), emailVerifiedAt: null,
    })) });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await prisma.conviteAcompanhamento.createMany({ data: candidatos.map(({ id, conviteId, email, index }) => ({
      id: conviteId, personalId: personal.id, email, tokenHash: digest(`reconsidera-token-${prefix}-${index}`),
      criadoEm: new Date(agora - 2 * 86_400_000), expiraEm: new Date(agora + 86_400_000),
      aceiteAguardandoVagaEm: new Date(agora - 86_400_000 + index), alunoAguardandoVagaId: id,
    })) });
    const fila = app.get(FilaConviteAcompanhamentoService);
    const ativos = { personalId: personal.id, encerradoEm: null };
    const estado = (indice: number) =>
      prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: candidatos[indice].conviteId } });

    // First pass with the slot open walks past the whole ineligible block without promoting anyone.
    await fila.reconciliar(personal.id);
    expect(await prisma.vinculoAcompanhamento.count({ where: ativos })).toBe(0);

    // Between the passes the head and the 101st both become eligible.
    await prisma.user.updateMany({ where: { id: { in: [candidatos[0].id, candidatos[100].id] } }, data: { emailVerifiedAt: new Date() } });
    await fila.reconciliar(personal.id);
    expect(await estado(0)).toMatchObject({ vinculoId: expect.any(String), alunoAguardandoVagaId: null });
    expect(await estado(100)).toMatchObject({ vinculoId: null, alunoAguardandoVagaId: candidatos[100].id });
    expect(await prisma.vinculoAcompanhamento.count({ where: ativos })).toBe(1);

    // With the other 99 still ineligible, the next slot goes past them to the 101st.
    const { vinculoId } = await estado(0);
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculoId! }, data: { encerradoEm: new Date() } });
    await fila.reconciliar(personal.id);
    expect(await estado(100)).toMatchObject({ vinculoId: expect.any(String), alunoAguardandoVagaId: null });
    for (const indice of [1, 50, 99]) {
      expect(await estado(indice)).toMatchObject({ vinculoId: null, alunoAguardandoVagaId: candidatos[indice].id });
    }
    expect(await prisma.vinculoAcompanhamento.count({ where: ativos })).toBe(1);
  });
});
