import type { EmailVerificationResultDto, EmailVerificationStatusDto } from '@academia/contracts';

export class EmailVerificationApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  status(): Promise<EmailVerificationStatusDto> {
    return this.call('', { method: 'GET' });
  }

  request(): Promise<EmailVerificationStatusDto> {
    return this.call('/request', { method: 'POST' });
  }

  confirm(code: string): Promise<EmailVerificationResultDto> {
    return this.call('/confirm', { method: 'POST', body: JSON.stringify({ code }) });
  }

  private async call<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/account/email-verification${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}`, 'Content-Type': 'application/json' },
    });
    if (!response.ok) throw new Error('Email verification request failed');
    return await response.json() as T;
  }
}
