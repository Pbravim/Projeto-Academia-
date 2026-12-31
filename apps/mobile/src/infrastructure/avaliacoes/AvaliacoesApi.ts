import type {
  Avaliacao, CodigoVinculoEmConsulta, CorrigirAvaliacao, PapelNoVinculo, PoseFotoAvaliacao, RevisaoAvaliacao, SalvarAvaliacao,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { codigoDaRecusa, RecusaApiError } from '../vinculos-acompanhamento/recusaVinculoEmConsulta';

export class AvaliacoesApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  listar(vinculoId: string, papel: PapelNoVinculo) {
    return this.request<Avaliacao[]>(vinculoId, `/consulta/${papel}`, 'GET');
  }

  historico(vinculoId: string, papel: PapelNoVinculo, id: string) {
    return this.request<RevisaoAvaliacao[]>(vinculoId, `/consulta/${papel}/${encodeURIComponent(id)}/historico`, 'GET');
  }

  marcarVista(vinculoId: string, id: string, revisao: number) {
    return this.request<{ revisao: number }>(vinculoId, `/${encodeURIComponent(id)}/vista`, 'POST', { revisao });
  }

  corrigir(vinculoId: string, id: string, dados: CorrigirAvaliacao) {
    return this.request<Avaliacao>(vinculoId, `/${encodeURIComponent(id)}/corrigir`, 'POST', dados);
  }

  salvar(vinculoId: string, id: string, dados: SalvarAvaliacao) {
    return this.request<Avaliacao>(vinculoId, `/${encodeURIComponent(id)}`, 'PUT', dados);
  }

  /** Com `versaoDoRascunho`, só publica se o rascunho ainda estiver nela. */
  publicar(vinculoId: string, id: string, versaoDoRascunho?: number) {
    const versao = versaoDoRascunho === undefined ? '' : `?versaoDoRascunho=${versaoDoRascunho}`;
    return this.request<Avaliacao>(vinculoId, `/${encodeURIComponent(id)}/publicar${versao}`, 'POST');
  }

  async anexarFoto(vinculoId: string, id: string, foto: FotoAvaliacaoParaEnvio, pose?: PoseFotoAvaliacao) {
    const corpo = new FormData();
    // A pose vai antes do arquivo: o servidor lê os campos na ordem em que chegam.
    if (pose) corpo.append('pose', pose);
    corpo.append('foto', foto as unknown as Blob);
    return await this.request<{ id: string }>(vinculoId, `/${encodeURIComponent(id)}/fotos`, 'POST', corpo);
  }

  async abrirFoto(vinculoId: string, papel: PapelNoVinculo, id: string, fotoId: string) {
    const path = `/consulta/${papel}/${encodeURIComponent(id)}/fotos/${encodeURIComponent(fotoId)}`;
    return await this.request<{ tipo: 'image/jpeg' | 'image/png'; bytes: Uint8Array }>(
      vinculoId, path, 'GET', undefined, async (response) => ({
        tipo: response.headers.get('Content-Type')?.split(';')[0] as 'image/jpeg' | 'image/png',
        bytes: new Uint8Array(await response.arrayBuffer()),
      }),
    );
  }

  private async request<T>(vinculoId: string, path: string, method: 'GET' | 'PUT' | 'POST',
    dados?: SalvarAvaliacao | CorrigirAvaliacao | { revisao: number } | FormData,
    ler: (response: Response) => Promise<T> = async (response) => await response.json() as T) {
    const json = dados !== undefined && !(dados instanceof FormData);
    const response = await this.fetchFn(`${this.baseUrl}/avaliacoes/vinculos/${encodeURIComponent(vinculoId)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.getAccessToken()}`,
        ...(json ? { 'Content-Type': 'application/json' } : {}),
      },
      body: json ? JSON.stringify(dados) : dados as FormData | undefined,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    // Só a escrita é recusada pelo Modo de consulta do vínculo; na leitura, 403 é acesso revogado.
    if (!response.ok) throw new AvaliacoesApiError(response.status, response.status === 403 && method !== 'GET' ? await codigoDaRecusa(response) : undefined);
    return await ler(response);
  }
}

export class AvaliacoesApiError extends RecusaApiError {
  constructor(status: number, code?: CodigoVinculoEmConsulta) {
    super('Avaliação indisponível', status, code);
  }
}

export interface FotoAvaliacaoParaEnvio { uri: string; name: string; type: 'image/jpeg' | 'image/png' }
export type AvaliacoesClient = Pick<AvaliacoesApi, 'listar' | 'salvar' | 'publicar' | 'corrigir' | 'historico' | 'marcarVista' | 'anexarFoto' | 'abrirFoto'>;
