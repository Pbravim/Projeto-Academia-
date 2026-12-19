import type { ConsultaAssinaturaProfissional } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class AssinaturaProfissionalApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  consultar() {
    return this.request('', 'GET');
  }

  /** Pede ao servidor que reconsulte o provedor de cobrança; o app nunca decide a vigência. */
  restaurar() {
    return this.request('/restauracao', 'POST');
  }

  private async request(path: string, method: 'GET' | 'POST'): Promise<ConsultaAssinaturaProfissional> {
    const response = await this.fetchFn(`${this.baseUrl}/assinatura-profissional${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}` },
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new AssinaturaProfissionalApiError(response.status);
    return await response.json() as ConsultaAssinaturaProfissional;
  }
}

export class AssinaturaProfissionalApiError extends Error {
  constructor(readonly status: number) {
    super('Assinatura profissional indisponível');
  }
}
