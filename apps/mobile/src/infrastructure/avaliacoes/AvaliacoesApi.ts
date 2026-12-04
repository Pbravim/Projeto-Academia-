import type { Avaliacao, PapelNoVinculo, SalvarAvaliacao } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class AvaliacoesApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  listar(vinculoId: string, papel: PapelNoVinculo) {
    return this.request<Avaliacao[]>(vinculoId, `/consulta/${papel}`, 'GET');
  }

  salvar(vinculoId: string, id: string, dados: SalvarAvaliacao) {
    return this.request<Avaliacao>(vinculoId, `/${encodeURIComponent(id)}`, 'PUT', dados);
  }

  publicar(vinculoId: string, id: string) {
    return this.request<Avaliacao>(vinculoId, `/${encodeURIComponent(id)}/publicar`, 'POST');
  }

  private async request<T>(vinculoId: string, path: string, method: 'GET' | 'PUT' | 'POST', dados?: SalvarAvaliacao) {
    const response = await this.fetchFn(`${this.baseUrl}/avaliacoes/vinculos/${encodeURIComponent(vinculoId)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.getAccessToken()}`,
        ...(dados ? { 'Content-Type': 'application/json' } : {}),
      },
      body: dados ? JSON.stringify(dados) : undefined,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new Error('Avaliação indisponível');
    return await response.json() as T;
  }
}

export type AvaliacoesClient = Pick<AvaliacoesApi, 'listar' | 'salvar' | 'publicar'>;
