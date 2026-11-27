import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { EmailVerificationMailer } from '../src/email-verification/email-verification.mailer';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'convites-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const route = '/api/v1/convites-acompanhamento';
const emailRoute = '/api/v1/account/email-verification';
const prefix = `convite-${randomUUID()}`;
const address = (label: string) => `${prefix}-${label}@example.test`;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

describe('Convites de acompanhamento (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const enviarConvite = jest.fn<Promise<boolean>, [string, string]>();
  const enviarCodigo = jest.fn<Promise<boolean>, [string, string]>();

  const http = () => request(app.getHttpServer());
  const enviar = (token: string, email: string) => http().post(route).auth(token, { type: 'bearer' }).send({ email });
  const operar = (op: 'consultar' | 'aceitar', sessao: string, token: string) =>
    http().post(`${route}/${op}`).auth(sessao, { type: 'bearer' }).send({ token });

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
          },
        } : undefined,
      },
    });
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
  });

  beforeEach(() => {
    enviarConvite.mockReset().mockResolvedValue(true);
    enviarCodigo.mockReset().mockResolvedValue(true);
  });

  afterAll(async () => {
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
