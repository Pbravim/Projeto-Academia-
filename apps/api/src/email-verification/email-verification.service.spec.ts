import { createHash } from 'node:crypto';

import { UnauthorizedException } from '@nestjs/common';
import type { EmailVerificationChallenge } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';

import { EmailVerificationController } from './email-verification.controller';
import type { EmailVerificationMailer } from './email-verification.mailer';
import { EmailVerificationService } from './email-verification.service';
import type { EmailAccount } from './email-verification.state';

const user = { id: 'user-1' };
const email = 'conta@example.test';
const now = new Date('2026-11-25T12:00:00.000Z');

function fixture() {
  let challenge: EmailVerificationChallenge | null = null;
  let account: EmailAccount | null = { email, emailVerifiedAt: null };
  const challengeStore = {
    findUnique: jest.fn(async () => challenge),
    upsert: jest.fn(async ({ create }: { create: EmailVerificationChallenge }) => { challenge = create; }),
    update: jest.fn(async () => {
      if (!challenge) throw new Error('Missing challenge');
      challenge = { ...challenge, attempts: challenge.attempts + 1 };
      return challenge;
    }),
    updateMany: jest.fn(async ({ where, data }: {
      where: { codeHash: string }; data: Pick<EmailVerificationChallenge, 'delivery'>;
    }) => {
      if (challenge?.codeHash === where.codeHash) challenge = { ...challenge, ...data };
    }),
    delete: jest.fn(async () => { challenge = null; }),
  };
  const tx = {
    $queryRaw: jest.fn(async () => account ? [account] : []),
    emailVerificationChallenge: challengeStore,
    user: {
      update: jest.fn(async ({ data }: { data: Pick<EmailAccount, 'emailVerifiedAt'> }) => {
        if (!account) throw new Error('Missing account');
        account = { ...account, ...data };
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn((work: (context: typeof tx) => unknown) => work(tx)),
    emailVerificationChallenge: challengeStore,
  } as unknown as PrismaService;
  const send = jest.fn<ReturnType<EmailVerificationMailer['send']>, [string, string]>().mockResolvedValue(true);
  const service = new EmailVerificationService(prisma, { send });
  return {
    controller: new EmailVerificationController(service),
    send,
    challengeStore,
    changeAccount: (updated: EmailAccount | null) => { account = updated; },
  };
}

describe('EmailVerificationService', () => {
  beforeEach(() => { jest.useFakeTimers().setSystemTime(now); });
  afterEach(() => { jest.useRealTimers(); });

  it('issues, hashes and consumes a code exactly once for the account', async () => {
    const { controller, send, challengeStore } = fixture();
    await expect(controller.status(user)).resolves.toEqual({ email, state: 'unverified', retryAt: null });
    const sent = await controller.request(user);
    const [[recipient, code]] = send.mock.calls;
    expect(recipient).toBe(email);
    expect(code).toMatch(/^[a-f0-9]{24}$/);
    expect(sent).toEqual({ email, state: 'sent', retryAt: '2026-11-25T12:01:00.000Z' });
    expect(JSON.stringify(sent)).not.toContain(code);
    expect(await challengeStore.findUnique()).toMatchObject({ codeHash: createHash('sha256').update(code).digest('hex') });
    await expect(controller.request(user)).resolves.toEqual(sent);
    const verified = { email, state: 'verified', retryAt: null };
    await expect(controller.confirm(user, { code: code.toUpperCase() })).resolves.toEqual({ result: 'confirmed', status: verified });
    await expect(controller.confirm(user, { code })).resolves.toEqual({ result: 'unavailable', status: verified });
    await expect(controller.request(user)).resolves.toEqual(verified);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(challengeStore.findUnique()).resolves.toBeNull();
  });

  it('exhausts attempts and replaces the old code after the cooldown', async () => {
    const { controller, send } = fixture();
    await controller.request(user);
    const oldCode = send.mock.calls[0][1];
    const wrongCode = oldCode.replace(/^./, oldCode[0] === '0' ? '1' : '0');
    for (let i = 0; i < 4; i++) {
      await expect(controller.confirm(user, { code: wrongCode })).resolves.toMatchObject({ result: 'invalid-code', status: { state: 'sent' } });
    }
    await expect(controller.confirm(user, { code: wrongCode })).resolves.toMatchObject({ result: 'invalid-code', status: { state: 'attempts-exhausted' } });
    await expect(controller.confirm(user, { code: oldCode })).resolves.toMatchObject({ result: 'unavailable', status: { state: 'attempts-exhausted' } });

    jest.advanceTimersByTime(60_000);
    await expect(controller.request(user)).resolves.toMatchObject({ state: 'sent' });
    await expect(controller.confirm(user, { code: oldCode })).resolves.toMatchObject({ result: 'invalid-code' });
    await expect(controller.confirm(user, { code: send.mock.calls[1][1] })).resolves.toMatchObject({ result: 'confirmed' });
  });

  it('expires at the validity boundary and allows resending after a delivery failure', async () => {
    const { controller, send } = fixture();
    send.mockResolvedValueOnce(false);
    await expect(controller.request(user)).resolves.toMatchObject({ state: 'delivery-failed' });
    jest.advanceTimersByTime(60_000);
    await expect(controller.request(user)).resolves.toMatchObject({ state: 'sent' });
    jest.advanceTimersByTime(15 * 60_000);
    await expect(controller.confirm(user, { code: send.mock.calls[1][1] })).resolves.toEqual({
      result: 'unavailable', status: { email, state: 'expired', retryAt: null },
    });
  });

  it('reports an in-progress delivery and recovers when it never finishes', async () => {
    const { controller, send } = fixture();
    let finish!: (sent: boolean) => void;
    let begin!: () => void;
    const started = new Promise<void>((resolve) => { begin = resolve; });
    send.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve; begin(); }));
    const request = controller.request(user);
    await started;
    await expect(controller.request(user)).resolves.toMatchObject({ state: 'sending' });
    jest.advanceTimersByTime(60_000);
    await expect(controller.status(user)).resolves.toMatchObject({ state: 'delivery-failed', retryAt: null });
    await expect(controller.request(user)).resolves.toMatchObject({ state: 'sent' });
    finish(false);
    await expect(request).resolves.toMatchObject({ state: 'sent' });
  });

  it('ignores a challenge for a different address and rejects an account that disappeared', async () => {
    const { controller, send, changeAccount } = fixture();
    await controller.request(user);
    const newEmail = 'outra@example.test';
    changeAccount({ email: newEmail, emailVerifiedAt: null });
    await expect(controller.confirm(user, { code: send.mock.calls[0][1] })).resolves.toEqual({
      result: 'unavailable', status: { email: newEmail, state: 'unverified', retryAt: null },
    });
    changeAccount(null);
    await expect(controller.status(user)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
