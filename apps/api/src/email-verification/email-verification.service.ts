import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { EmailVerificationResultDto } from '@academia/contracts';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { EmailVerificationChallenge, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { EmailVerificationMailer } from './email-verification.mailer';
import { canConfirm, EMAIL_CODE_VALIDITY_MINUTES, type EmailAccount, emailStatus } from './email-verification.state';

const hash = (code: string) => createHash('sha256').update(code.toLowerCase()).digest('hex');

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: EmailVerificationMailer,
  ) {}

  getStatus(userId: string) {
    return this.withAccount(userId, (_tx, account, challenge, now) =>
      Promise.resolve(emailStatus(account, challenge, now)),
    );
  }

  async request(userId: string) {
    const issue = await this.withAccount(userId, async (tx, account, challenge, now) => {
      const status = emailStatus(account, challenge, now);
      if (status.state === 'verified' || status.retryAt) return { status };

      const code = randomBytes(12).toString('hex');
      const data = {
        email: account.email,
        codeHash: hash(code),
        createdAt: now,
        expiresAt: new Date(now.getTime() + EMAIL_CODE_VALIDITY_MINUTES * 60_000),
        attempts: 0,
        delivery: 'SENDING' as const,
      };
      await tx.emailVerificationChallenge.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      return { email: account.email, code, codeHash: data.codeHash };
    });
    if (issue.status) return issue.status;

    // A slow provider must not hold the account lock. Match the challenge so a
    // late response cannot revive a code after replacement, consumption or email change.
    const sent = await this.mailer.send(issue.email, issue.code);
    await this.prisma.emailVerificationChallenge.updateMany({
      where: { userId, codeHash: issue.codeHash },
      data: { delivery: sent ? 'SENT' : 'FAILED' },
    });
    return this.getStatus(userId);
  }

  confirm(userId: string, code: string): Promise<EmailVerificationResultDto> {
    return this.withAccount(userId, async (tx, account, challenge, now) => {
      if (account.emailVerifiedAt || !challenge || !canConfirm(challenge, now)) {
        return { result: 'unavailable', status: emailStatus(account, challenge, now) };
      }

      if (!timingSafeEqual(Buffer.from(hash(code), 'hex'), Buffer.from(challenge.codeHash, 'hex'))) {
        const updated = await tx.emailVerificationChallenge.update({
          where: { userId }, data: { attempts: { increment: 1 } },
        });
        return { result: 'invalid-code', status: emailStatus(account, updated, now) };
      }

      await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: now } });
      await tx.emailVerificationChallenge.delete({ where: { userId } });
      return { result: 'confirmed', status: emailStatus({ ...account, emailVerifiedAt: now }, null, now) };
    });
  }

  private withAccount<T>(userId: string, work: (
    tx: Prisma.TransactionClient, account: EmailAccount, challenge: EmailVerificationChallenge | null, now: Date,
  ) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize issuance and consumption against each other and against updates to users.email.
      // `NO KEY` is enough for that and, unlike `FOR UPDATE`, does not wait for a running sync (see auth/conta-travada.ts).
      const [account] = await tx.$queryRaw<EmailAccount[]>`
        SELECT email, email_verified_at AS "emailVerifiedAt" FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
      if (!account) throw new UnauthorizedException();
      const challenge = await tx.emailVerificationChallenge.findUnique({ where: { userId } });
      return work(tx, account, challenge?.email === account.email ? challenge : null, new Date());
    });
  }
}
