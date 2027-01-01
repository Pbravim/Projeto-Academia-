import type {
  AvaliacaoCompartilhada, ConfiguracaoCompartilhamentoSessoes, ConfiguracaoRetornoSessoes, EstadoItemCompartilhado, PaginaItensCompartilhados,
  PaginaItensCompartilhaveis, PaginaSessoesCompartilhadas, PapelNoVinculo, RegistroVinculoAcompanhamento, TipoItemCompartilhavel,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { codigoDaRecusa,type CodigoRecusa } from './recusaVinculoEmConsulta';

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

  consultarRetorno(vinculoId: string) {
    return this.request<ConfiguracaoRetornoSessoes | null>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/retorno`, 'GET', undefined, true, true);
  }

  revogarRetorno(vinculoId: string) {
    return this.request<ConfiguracaoRetornoSessoes | null>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/retorno`, 'DELETE', undefined, true, true);
  }

  listarSessoesCompartilhadas(vinculoId: string, cursor?: string) {
    const sufixo = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.request<PaginaSessoesCompartilhadas>(`/personal/${encodeURIComponent(vinculoId)}/compartilhamentos/sessoes${sufixo}`, 'GET', undefined, true);
  }

  listarItensCompartilhaveis(vinculoId: string, cursor?: string) {
    return this.request<PaginaItensCompartilhaveis>(`/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/itens${sufixoCursor(cursor)}`, 'GET', undefined, true);
  }

  /** Concede um único item ao vínculo destinatário; avaliação exige a revisão publicada que o aluno viu. */
  concederItem(vinculoId: string, tipo: TipoItemCompartilhavel, id: string, revisao?: number) {
    return this.request<EstadoItemCompartilhado>(
      `/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/itens/${tipo}/${encodeURIComponent(id)}`, 'PUT',
      tipo === 'avaliacao' ? { revisao } : {}, true,
    );
  }

  revogarItem(vinculoId: string, tipo: TipoItemCompartilhavel, id: string) {
    return this.request<EstadoItemCompartilhado>(
      `/aluno/${encodeURIComponent(vinculoId)}/compartilhamentos/itens/${tipo}/${encodeURIComponent(id)}`, 'DELETE', undefined, true,
    );
  }

  listarItensCompartilhados(vinculoId: string, cursor?: string) {
    return this.request<PaginaItensCompartilhados>(`/personal/${encodeURIComponent(vinculoId)}/compartilhamentos/itens${sufixoCursor(cursor)}`, 'GET', undefined, true);
  }

  lerAvaliacaoCompartilhada(vinculoId: string, avaliacaoId: string) {
    return this.request<AvaliacaoCompartilhada>(
      `/personal/${encodeURIComponent(vinculoId)}/compartilhamentos/itens/avaliacoes/${encodeURIComponent(avaliacaoId)}`, 'GET', undefined, true,
    );
  }

  async abrirFotoCompartilhada(vinculoId: string, fotoId: string): Promise<{ tipo: 'image/jpeg' | 'image/png'; bytes: Uint8Array }> {
    const response = await this.send(`/personal/${encodeURIComponent(vinculoId)}/compartilhamentos/itens/fotos/${encodeURIComponent(fotoId)}`, 'GET', undefined, true);
    return {
      tipo: response.headers.get('Content-Type')?.split(';')[0] as 'image/jpeg' | 'image/png',
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }

  private async request<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown, noStore = false, allowNoContent = false): Promise<T> {
    const response = await this.send(path, method, body, noStore);
    if (allowNoContent && response.status === 204) return null as T;
    return await response.json() as T;
  }

  private async send(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown, noStore = false): Promise<Response> {
    const response = await this.fetchFn(`${this.baseUrl}/vinculos-acompanhamento${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}`, ...(noStore ? { 'Cache-Control': 'no-store' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new VinculoAcompanhamentoApiError(response.status, response.status === 403 ? await codigoDaRecusa(response) : undefined);
    return response;
  }
}

function sufixoCursor(cursor?: string) {
  return cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
}

/** Falha HTTP com o status, para a UI distinguir perda de acesso (403/404/409) de falha de rede; no 403, o código da recusa. */
export class VinculoAcompanhamentoApiError extends Error {
  constructor(readonly status: number, readonly code?: CodigoRecusa) {
    super('Vínculo de acompanhamento indisponível');
  }
}
