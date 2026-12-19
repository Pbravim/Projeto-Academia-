import type { CodigoEscolhaVinculosAtivos, ConsultaReducaoCapacidade } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

/** Resultado da redução de capacidade, capacidade futura e escolha prévia dos vínculos que continuam ativos. */
export class ReducaoCapacidadeApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  consultar() {
    return this.request('', 'GET');
  }

  /** Substitui a escolha anterior; lista vazia a desfaz. O servidor confere o limite e os vínculos. */
  escolher(vinculoIds: readonly string[]) {
    return this.request('/escolha', 'PUT', { vinculoIds });
  }

  private async request(path: string, method: 'GET' | 'PUT', body?: object): Promise<ConsultaReducaoCapacidade> {
    const response = await this.fetchFn(`${this.baseUrl}/assinatura-profissional/reducao${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.getAccessToken()}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new ReducaoCapacidadeApiError(response.status, await codigoDoErro(response));
    return await response.json() as ConsultaReducaoCapacidade;
  }
}

const CODIGOS: readonly CodigoEscolhaVinculosAtivos[] = ['ESCOLHA_ACIMA_DO_LIMITE', 'ESCOLHA_COM_VINCULO_INVALIDO', 'ESCOLHA_SEM_REDUCAO_PROGRAMADA'];

async function codigoDoErro(response: Response): Promise<CodigoEscolhaVinculosAtivos | undefined> {
  try {
    const { code } = await response.json() as { code?: unknown };
    return CODIGOS.find((conhecido) => conhecido === code);
  } catch {
    return undefined;
  }
}

export class ReducaoCapacidadeApiError extends Error {
  constructor(readonly status: number, readonly code?: CodigoEscolhaVinculosAtivos) {
    super('Redução de capacidade indisponível');
  }
}
