import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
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

  it('grava as tentativas erradas, mesmo simultâneas, e recusa o código vencido', async () => {
    const titular = await conta('tentativas');
    const usuario = await prisma.user.findUniqueOrThrow({ where: { email: titular.email } });
    const where = { userId: usuario.id };
    const codigo = await pedirCodigo(titular.email);
    const tentar = (valor: string) => post('senha/redefinir', { email: titular.email, codigo: valor, novaSenha: randomUUID() });
    const errado = codigo.replace(/^./, codigo[0] === '0' ? '1' : '0');
    await Promise.all(Array.from({ length: 5 }, () => tentar(errado).expect(400)));
    expect(await prisma.redefinicaoSenha.findUnique({ where })).toMatchObject({ tentativas: 5 });
    await tentar(codigo).expect(400);
    await prisma.redefinicaoSenha.update({ where, data: { tentativas: 0, expiraEm: new Date(Date.now() - 1) } });
    await tentar(codigo).expect(400);
  });

  it('troca com a senha atual, derruba as sessões anteriores e devolve uma que vale', async () => {
    const titular = await conta('trocar');
    const trocar = (senhaAtual: string) => post('senha/trocar', { senhaAtual, novaSenha: randomUUID() }).auth(titular.accessToken, { type: 'bearer' });
    await trocar(randomUUID()).expect(400);
    const { body } = await trocar(titular.senha).expect(200);
    await post('refresh', { refreshToken: titular.refreshToken }).expect(401);
    await post('refresh', { refreshToken: body.refreshToken }).expect(200);
  });
});
