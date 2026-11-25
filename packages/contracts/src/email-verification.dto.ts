export type EmailVerificationState =
  | 'unverified'
  | 'sending'
  | 'sent'
  | 'delivery-failed'
  | 'expired'
  | 'attempts-exhausted'
  | 'verified';

export interface EmailVerificationStatusDto {
  email: string;
  state: EmailVerificationState;
  retryAt: string | null;
}

export interface EmailVerificationResultDto {
  result: 'confirmed' | 'invalid-code' | 'unavailable';
  status: EmailVerificationStatusDto;
}
