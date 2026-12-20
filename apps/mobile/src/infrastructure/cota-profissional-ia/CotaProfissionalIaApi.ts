import type { ConsultaCotaProfissionalIa } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

/** Saldo da Cota profissional de IA; o app só exibe o que o servidor calcula. */
export class CotaProfissionalIaApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async consultar(): Promise<ConsultaCotaProfissionalIa> {
    const response = await this.fetchFn(`${this.baseUrl}/assinatura-profissional/cota-ia`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${await this.getAccessToken()}` },
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new CotaProfissionalIaApiError(response.status);
    return await response.json() as ConsultaCotaProfissionalIa;
  }
}

export class CotaProfissionalIaApiError extends Error {
  constructor(readonly status: number) {
    super('Cota profissional de IA indisponível');
  }
}
