export type EmailVerificationChallengeState = 'sending' | 'sent' | 'delivery-failed' | 'expired' | 'attempts-exhausted';

export type EmailVerificationState = 'unverified' | 'verified' | EmailVerificationChallengeState;

export interface EmailVerificationStatusDto {
  email: string;
  state: EmailVerificationState;
  retryAt: string | null;
}

export interface EmailVerificationResultDto {
  result: 'confirmed' | 'invalid-code' | 'unavailable';
  status: EmailVerificationStatusDto;
}
