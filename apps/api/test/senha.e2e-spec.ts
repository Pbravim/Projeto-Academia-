import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { SenhaMailer } from '../src/auth/senha/senha.mailer';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'senha-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `senha-${randomUUID()}`;

describe('Recuperação e troca de senha (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const enviar = jest.fn<Promise<boolean>, [string, string]>();

  const post = (rota: string, corpo: object) => request(app.getHttpServer()).post(`/api/v1/auth/${rota}`).send(corpo);
  async function conta(rotulo: string) {
    const email = `${prefixo}-${rotulo}@example.test`;
    const senha = randomUUID();
    const { body } = await post('register', { email, password: senha }).expect(201);
    return { email, senha, ...(body as { accessToken: string; refreshToken: string }) };
  }
  async function pedirCodigo(email: string): Promise<string> {
    enviar.mockClear();
    await post('senha/esqueci', { email }).expect(204);
    // O envio acontece depois da resposta.
    for (let i = 0; i < 200 && !enviar.mock.calls.length; i++) await new Promise((resolve) => { setTimeout(resolve, 25); });
    expect(enviar).toHaveBeenCalledTimes(1);
    return enviar.mock.calls[0][1];
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SenhaMailer).useValue({ enviar })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });
  beforeEach(() => { enviar.mockReset().mockResolvedValue(true); });
  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('redefine com o código uma única vez e encerra as sessões', async () => {
    const titular = await conta('redefinir');
    const codigo = await pedirCodigo(titular.email);
    const novaSenha = randomUUID();
    const corpo = { email: titular.email, codigo, novaSenha };
    const respostas = await Promise.all([post('senha/redefinir', corpo), post('senha/redefinir', corpo)]);
    expect(respostas.map(({ status }) => status).sort()).toEqual([204, 400]);
    await post('refresh', { refreshToken: titular.refreshToken }).expect(401);
    await post('login', { email: titular.email, password: titular.senha }).expect(401);
    await post('login', { email: titular.email, password: novaSenha }).expect(200);
  });

  it('tentativas erradas simultâneas não inutilizam o código; o vencido é recusado', async () => {
    const titular = await conta('tentativas');
    const usuario = await prisma.user.findUniqueOrThrow({ where: { email: titular.email } });
    const where = { userId: usuario.id };
    const codigo = await pedirCodigo(titular.email);
    const tentar = (valor: string) => post('senha/redefinir', { email: titular.email, codigo: valor, novaSenha: randomUUID() });
    const errado = codigo.replace(/^./, codigo[0] === '0' ? '1' : '0');
    await Promise.all(Array.from({ length: 6 }, () => tentar(errado).expect(400)));
    const { expiraEm } = await prisma.redefinicaoSenha.findUniqueOrThrow({ where });
    await prisma.redefinicaoSenha.update({ where, data: { expiraEm: new Date(Date.now() - 1) } });
    await tentar(codigo).expect(400);
    await prisma.redefinicaoSenha.update({ where, data: { expiraEm } });
    await tentar(codigo).expect(204);
  });

  it('troca com a senha atual, derruba as sessões anteriores e devolve uma que vale', async () => {
    const titular = await conta('trocar');
    const trocar = (senhaAtual: string) => post('senha/trocar', { senhaAtual, novaSenha: randomUUID() }).auth(titular.accessToken, { type: 'bearer' });
    await trocar(randomUUID()).expect(400);
    const { body } = await trocar(titular.senha).expect(200);
    await post('refresh', { refreshToken: titular.refreshToken }).expect(401);
    await post('refresh', { refreshToken: body.refreshToken }).expect(200);
  });

  const tokensDe = (email: string) => prisma.refreshToken.count({ where: { user: { email } } });

  it('login que conferiu a senha antiga e só grava depois da redefinição: 401 e nenhuma sessão', async () => {
    const titular = await conta('login-simultaneo');
    const codigo = await pedirCodigo(titular.email);
    const auth = app.get(AuthService);
    const login = auth.login.bind(auth);
    // A senha antiga já foi conferida pelo guard quando a redefinição entra e termina.
    const espia = jest.spyOn(auth, 'login').mockImplementationOnce(async (...args) => {
      await post('senha/redefinir', { email: titular.email, codigo, novaSenha: randomUUID() }).expect(204);
      return login(...args);
    });
    await post('login', { email: titular.email, password: titular.senha }).expect(401);
    expect(espia).toHaveBeenCalledTimes(1);
    expect(await tokensDe(titular.email)).toBe(0);
    espia.mockRestore();
  });

  it('refresh no meio de uma redefinição: sem impasse, e o token renovado também cai', async () => {
    const titular = await conta('refresh-simultaneo');
    const codigo = await pedirCodigo(titular.email);
    const auth = app.get(AuthService);
    const emitir = auth.emitirTokens.bind(auth);
    let redefinicao: Promise<{ status: number }> | undefined;
    // O refresh já apagou o token antigo; só grava o novo quando a redefinição estiver parada numa trava.
    const espia = jest.spyOn(auth, 'emitirTokens').mockImplementationOnce(async (...args) => {
      redefinicao = post('senha/redefinir', { email: titular.email, codigo, novaSenha: randomUUID() }).then((resposta) => resposta);
      for (let i = 0; i < 80; i++) {
        const [{ parados }] = await prisma.$queryRaw<{ parados: number }[]>`
          SELECT count(*)::int AS parados FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (parados) return emitir(...args);
        await new Promise((resolve) => { setTimeout(resolve, 25); });
      }
      throw new Error('a redefinição não chegou a esperar o refresh');
    });
    const { body } = await post('refresh', { refreshToken: titular.refreshToken }).expect(200);
    expect((await redefinicao!).status).toBe(204);
    expect(await tokensDe(titular.email)).toBe(0);
    await post('refresh', { refreshToken: body.refreshToken }).expect(401);
    espia.mockRestore();
  });

  it('o token de acesso anterior à redefinição não registra mais o aparelho para avisos', async () => {
    const titular = await conta('push');
    const codigo = await pedirCodigo(` ${titular.email.toUpperCase()} `);
    await post('senha/redefinir', { email: titular.email, codigo, novaSenha: randomUUID() }).expect(204);
    await request(app.getHttpServer()).put(`/api/v1/chat-acompanhamento/dispositivos/${randomUUID()}`)
      .auth(titular.accessToken, { type: 'bearer' }).send({ token: `ExponentPushToken[${randomUUID()}]` }).expect(401);
    expect(await prisma.pushDispositivo.count({ where: { conta: { email: titular.email } } })).toBe(0);
  });

  it('com o teto de envios atingido, só envia outro código quando nenhum vale mais', async () => {
    const titular = await conta('teto');
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: titular.email } });
    const vigente = await pedirCodigo(titular.email);
    const haMinutos = (minutos: number) => new Date(Date.now() - minutos * 60_000);
    const envios = [18, 17, 16, 15, 14].map(haMinutos);
    await prisma.redefinicaoSenha.update({ where: { userId }, data: { envios, criadoEm: haMinutos(14), expiraEm: haMinutos(-1) } });
    enviar.mockClear();
    await post('senha/esqueci', { email: titular.email }).expect(204);
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    expect(enviar).not.toHaveBeenCalled();

    await prisma.redefinicaoSenha.update({ where: { userId }, data: { criadoEm: haMinutos(15), expiraEm: haMinutos(0) } });
    const novo = await pedirCodigo(titular.email);
    const redefinir = (codigo: string) => post('senha/redefinir', { email: titular.email, codigo, novaSenha: randomUUID() });
    await redefinir(vigente).expect(400);
    await redefinir(novo).expect(204);
  });

  it('entra com o e-mail em outra caixa depois de redefinir; com duas contas parecidas, só o endereço exato', async () => {
    const titular = await conta('Maiuscula');
    const digitado = ` ${titular.email.toLowerCase()} `;
    const novaSenha = randomUUID();
    await post('senha/redefinir', { email: digitado, codigo: await pedirCodigo(digitado), novaSenha }).expect(204);
    await post('login', { email: digitado, password: novaSenha }).expect(200);
    await post('login', { email: digitado, password: titular.senha }).expect(401);

    const parecida = await conta('maiuscula');
    await post('login', { email: parecida.email, password: novaSenha }).expect(401);
    await post('login', { email: parecida.email, password: parecida.senha }).expect(200);
    await post('login', { email: titular.email, password: novaSenha }).expect(200);
    const ambigua = await post('login', { email: titular.email.toUpperCase(), password: novaSenha }).expect(401);
    const inexistente = await post('login', { email: `${prefixo}-ninguem@example.test`, password: novaSenha }).expect(401);
    expect(ambigua.body).toEqual(inexistente.body);
  });

  it('mantém o índice da busca por e-mail sem maiúsculas, que o schema.prisma não declara', async () => {
    const indices = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'users_email_minusculas_idx'`;
    expect(indices.map(({ indexdef }) => indexdef)).toEqual([expect.stringContaining('lower(email)')]);
  });
});
