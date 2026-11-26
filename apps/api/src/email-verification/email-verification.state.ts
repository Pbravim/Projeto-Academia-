import type { EmailVerificationChallengeState, EmailVerificationStatusDto } from '@academia/contracts';
import type { EmailVerificationChallenge, User } from '@prisma/client';

export const EMAIL_RESEND_WAIT_MS = 60_000;
export const EMAIL_CODE_VALIDITY_MINUTES = 15;
const MAX_ATTEMPTS = 5;

export type EmailAccount = Pick<User, 'email' | 'emailVerifiedAt'>;

export function canConfirm(challenge: EmailVerificationChallenge, now: Date): boolean {
  return challenge.expiresAt > now && challenge.attempts < MAX_ATTEMPTS;
}

function verificationState(
  challenge: EmailVerificationChallenge,
  now: Date,
  coolingDown: boolean,
): EmailVerificationChallengeState {
  if (challenge.expiresAt <= now) return 'expired';
  if (challenge.attempts >= MAX_ATTEMPTS) return 'attempts-exhausted';
  if (challenge.delivery === 'SENT') return 'sent';
  if (challenge.delivery === 'SENDING' && coolingDown) return 'sending';
  return 'delivery-failed';
}

export function emailStatus(account: EmailAccount, challenge: EmailVerificationChallenge | null, now: Date): EmailVerificationStatusDto {
  const { email, emailVerifiedAt } = account;
  if (emailVerifiedAt) return { email, state: 'verified', retryAt: null };
  if (!challenge) return { email, state: 'unverified', retryAt: null };

  const nextRequest = new Date(challenge.createdAt.getTime() + EMAIL_RESEND_WAIT_MS);
  const coolingDown = nextRequest > now;
  return {
    email,
    state: verificationState(challenge, now, coolingDown),
    retryAt: coolingDown ? nextRequest.toISOString() : null,
  };
}
