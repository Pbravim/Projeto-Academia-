import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { EmailVerificationMailer } from '../src/email-verification/email-verification.mailer';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'email-verification-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefix = `verify-${randomUUID()}`;
const route = '/api/v1/account/email-verification';
const cadastro = '/api/v1/cadastro-profissional';
const dadosCadastro = { nome: 'Pessoa de Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP' };

describe('Confirmação de e-mail (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const send = jest.fn<Promise<boolean>, [string, string]>();

  function http() { return request(app.getHttpServer()); }
  function status(token: string) { return http().get(route).auth(token, { type: 'bearer' }).expect(200); }
  function issue(token: string) { return http().post(`${route}/request`).auth(token, { type: 'bearer' }).expect(200); }
  function confirm(token: string, code: string) {
    return http().post(`${route}/confirm`).auth(token, { type: 'bearer' }).send({ code });
  }

  async function existing(label: string) {
    const email = `${prefix}-${label}@example.test`;
    const user = await prisma.user.create({ data: { email, password: randomUUID() } });
    const token = app.get(JwtService).sign({ sub: user.id, email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { ...user, token };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailVerificationMailer).useValue({ send }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(() => { send.mockReset().mockResolvedValue(true); });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await app?.close();
  });

  it('supports a new account and keeps training available before confirming', async () => {
    const email = `${prefix}-new@example.test`;
    const { body: { accessToken: token } } = await http().post('/api/v1/auth/register')
      .send({ email, password: randomUUID() }).expect(201);
    await http().get('/api/v1/treinos').auth(token, { type: 'bearer' }).expect(200);
    const read = await status(token);
    expect(read.headers['cache-control']).toBe('no-store');
    expect(read.body).toEqual({ email, state: 'unverified', retryAt: null });

    await confirm(token, 'invalid').expect(400);
    const { body } = await issue(token);
    const [[recipient, code]] = send.mock.calls;
    expect(recipient).toBe(email);
    expect(body).toEqual({ email, state: 'sent', retryAt: expect.any(String) });
    expect(JSON.stringify(body)).not.toContain(code);
    const { body: verified } = await confirm(token, code).expect(200);
    expect(verified).toEqual({ result: 'confirmed', status: { email, state: 'verified', retryAt: null } });
  });

  it('rejects anonymous calls and rejects a different account’s code', async () => {
    await http().get(route).expect(401);
    await http().post(`${route}/request`).expect(401);
    await http().post(`${route}/confirm`).expect(401);
    const a = await existing('account-a');
    const b = await existing('account-b');
    await issue(a.token);
    await issue(b.token);
    const [[toA, codeA], [toB, codeB]] = send.mock.calls;
    expect([toA, toB]).toEqual([a.email, b.email]);
    const crossAccount = await confirm(b.token, codeA).expect(200);
    expect(crossAccount.body).toMatchObject({ result: 'invalid-code', status: { email: b.email, state: 'sent' } });
    expect((await confirm(b.token, codeB).expect(200)).body.result).toBe('confirmed');
    expect((await status(a.token)).body.state).toBe('sent');
  });

  it('aprova o CREF antes de confirmar o e-mail e mantém as duas conquistas na mesma conta', async () => {
    const titular = await existing('cref-primeiro');
    const revisora = await existing('revisora');
    const profissional = app.get(CadastroProfissionalService);
    const revisoresAnteriores = process.env.CADASTRO_PROFISSIONAL_REVISORES;
    const { body: pedido } = await http().post(cadastro)
      .auth(titular.token, { type: 'bearer' }).send(dadosCadastro).expect(201);

    process.env.CADASTRO_PROFISSIONAL_REVISORES = revisora.id;
    try {
      await http().post(`${cadastro}/revisao/${pedido.id}`).auth(revisora.token, { type: 'bearer' })
        .send({ resultado: 'APROVADO', validadeCip: '2099-12-31' }).expect(200);
    } finally {
      if (revisoresAnteriores === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
      else process.env.CADASTRO_PROFISSIONAL_REVISORES = revisoresAnteriores;
    }

    await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    expect((await status(titular.token)).body.state).toBe('unverified');
    await issue(titular.token);
    const [[recipient, code]] = send.mock.calls;
    expect(recipient).toBe(titular.email);
    expect((await confirm(titular.token, code).expect(200)).body.result).toBe('confirmed');

    expect((await status(titular.token)).body.state).toBe('verified');
    const { body } = await http().get(cadastro).auth(titular.token, { type: 'bearer' }).expect(200);
    expect(body.pedido).toMatchObject({ id: pedido.id, estado: 'APROVADO' });
    await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
  });

  it('confirma o e-mail de uma conta sem cadastro profissional', async () => {
    const titular = await existing('email-primeiro');
    await issue(titular.token);
    const [[, code]] = send.mock.calls;
    expect((await confirm(titular.token, code).expect(200)).body.result).toBe('confirmed');
    await http().get(cadastro).auth(titular.token, { type: 'bearer' }).expect(200, { pedido: null });
    await expect(app.get(CadastroProfissionalService).exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });

    await http().post(cadastro).auth(titular.token, { type: 'bearer' }).send(dadosCadastro).expect(201);
    expect((await status(titular.token)).body.state).toBe('verified');
  });

  it('permits one concurrent delivery and one transactional consumption', async () => {
    const user = await existing('concurrent');
    let resolveSend!: (sent: boolean) => void;
    let markSending!: () => void;
    const sending = new Promise<void>((resolve) => { markSending = resolve; });
    send.mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveSend = resolve; markSending(); }));
    const first = issue(user.token).then((response) => response);
    await Promise.race([sending, first.then(() => { throw new Error('Request finished before reaching the mailer'); })]);
    try {
      const duplicate = await issue(user.token);
      expect(duplicate.body.state).toBe('sending');
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      resolveSend(true);
      await first;
    }
    expect((await first).body.state).toBe('sent');
    const code = send.mock.calls[0][1];
    const results = await Promise.all([confirm(user.token, code).expect(200), confirm(user.token, code).expect(200)]);
    expect(results.map(({ body }) => body.result).sort()).toEqual(['confirmed', 'unavailable']);
    expect(await prisma.emailVerificationChallenge.findUnique({ where: { userId: user.id } })).toBeNull();
  });

  it('handles provider failure, resend, expiry and persistent attempt limits', async () => {
    const user = await existing('lifecycle');
    const where = { userId: user.id };
    send.mockResolvedValueOnce(false);
    expect((await issue(user.token)).body.state).toBe('delivery-failed');
    expect((await status(user.token)).body.state).toBe('delivery-failed');
    await issue(user.token);
    expect(send).toHaveBeenCalledTimes(1);
    const oldCode = send.mock.calls[0][1];

    await prisma.emailVerificationChallenge.update({ where, data: { createdAt: new Date(Date.now() - 61_000) } });
    expect((await issue(user.token)).body.state).toBe('sent');
    expect((await confirm(user.token, oldCode).expect(200)).body.result).toBe('invalid-code');
    await Promise.all(Array.from({ length: 4 }, () => confirm(user.token, oldCode).expect(200)));
    const activeCode = send.mock.calls[1][1];
    expect((await confirm(user.token, activeCode).expect(200)).body).toMatchObject({ result: 'unavailable', status: { state: 'attempts-exhausted' } });
    expect(await prisma.emailVerificationChallenge.findUnique({ where })).toMatchObject({ attempts: 5 });

    await prisma.emailVerificationChallenge.update({ where, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await confirm(user.token, activeCode).expect(200)).body).toMatchObject({ result: 'unavailable', status: { state: 'expired' } });
  });

  it('invalidates the old address during delivery and preserves the account and workouts', async () => {
    const user = await existing('old-address');
    const nextEmail = `${prefix}-new-address@example.test`;
    const stamp = new Date().toISOString();
    const workout = await prisma.treino.create({ data: { id: randomUUID(), userId: user.id, name: 'Treino', createdAt: stamp, updatedAt: stamp } });
    send.mockImplementationOnce(async () => {
      await prisma.user.update({ where: { id: user.id }, data: { email: nextEmail } });
      return true;
    });
    expect((await issue(user.token)).body).toEqual({ email: nextEmail, state: 'unverified', retryAt: null });
    expect(await prisma.emailVerificationChallenge.findUnique({ where: { userId: user.id } })).toBeNull();
    expect((await confirm(user.token, send.mock.calls[0][1]).expect(200)).body.result).toBe('unavailable');

    await issue(user.token);
    const [, [recipient, newCode]] = send.mock.calls;
    expect(recipient).toBe(nextEmail);
    expect((await confirm(user.token, newCode).expect(200)).body.result).toBe('confirmed');
    const unchanged = await prisma.user.update({ where: { id: user.id }, data: { email: nextEmail } });
    expect(unchanged.emailVerifiedAt).toBeInstanceOf(Date);
    const reverted = await prisma.user.update({ where: { id: user.id }, data: { email: user.email } });
    expect(reverted).toMatchObject({ id: user.id, email: user.email, emailVerifiedAt: null });
    expect((await status(user.token)).body.state).toBe('unverified');
    await http().get(`/api/v1/treinos/${workout.id}`).auth(user.token, { type: 'bearer' }).expect(200)
      .expect(({ body }) => { expect(body).toMatchObject({ id: workout.id, userId: user.id }); });
  });
});
