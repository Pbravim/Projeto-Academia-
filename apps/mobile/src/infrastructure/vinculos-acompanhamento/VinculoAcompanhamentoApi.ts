import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class VinculoAcompanhamentoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  consultar(papel: PapelNoVinculo) {
    return this.request<RegistroVinculoAcompanhamento[]>(`/${papel}`, 'GET');
  }

  encerrar(papel: PapelNoVinculo, id: string) {
    return this.request<RegistroVinculoAcompanhamento>(`/${papel}/${encodeURIComponent(id)}/encerrar`, 'POST');
  }

  private async request<T>(path: string, method: 'GET' | 'POST'): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/vinculos-acompanhamento${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}` },
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new Error('Vínculo de acompanhamento indisponível');
    return await response.json() as T;
  }
}
