import type { ConfiguracaoCompartilhamentoSessoes, PaginaSessoesCompartilhadas, PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';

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

  consultarCompartilhamento(vinculoId: string) {
    return this.request<ConfiguracaoCompartilhamentoSessoes | null>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/sessoes`, 'GET', undefined, true, true);
  }

  concederCompartilhamento(vinculoId: string, dados: Pick<ConfiguracaoCompartilhamentoSessoes, 'inicio' | 'fim' | 'fuso'>) {
    return this.request<ConfiguracaoCompartilhamentoSessoes>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/sessoes`, 'PUT', dados, true);
  }

  revogarCompartilhamento(vinculoId: string) {
    return this.request<ConfiguracaoCompartilhamentoSessoes | null>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/sessoes`, 'DELETE', undefined, true, true);
  }

  listarSessoesCompartilhadas(vinculoId: string, cursor?: string) {
    const sufixo = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.request<PaginaSessoesCompartilhadas>(`/personal/${encodeURIComponent(vinculoId)}/compartilhamentos/sessoes${sufixo}`, 'GET', undefined, true);
  }

  private async request<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown, noStore = false, allowNoContent = false): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/vinculos-acompanhamento${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}`, ...(noStore ? { 'Cache-Control': 'no-store' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new Error('Vínculo de acompanhamento indisponível');
    if (allowNoContent && response.status === 204) return null as T;
    return await response.json() as T;
  }
}
