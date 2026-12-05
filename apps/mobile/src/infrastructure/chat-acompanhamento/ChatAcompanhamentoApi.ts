import type { EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class ConversaIndisponivelError extends Error {}
export class ConversaEncerradaError extends Error {}

export class ChatAcompanhamentoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  consultar(papel: PapelNoVinculo, vinculoId: string, anterior?: string) {
    const pagina = anterior ? `?anterior=${encodeURIComponent(anterior)}` : '';
    return this.request<PaginaConversaAcompanhamento>(`/${papel}/${encodeURIComponent(vinculoId)}${pagina}`);
  }

  enviar(papel: PapelNoVinculo, vinculoId: string, dados: EnviarMensagemAcompanhamento) {
    return this.request<MensagemAcompanhamento>(`/${papel}/${encodeURIComponent(vinculoId)}`, dados);
  }

  historicos() {
    return this.request<HistoricoConversaAcompanhamento[]>('/historicos');
  }

  private async request<T>(path: string, dados?: EnviarMensagemAcompanhamento): Promise<T> {
    const authorization = { Authorization: `Bearer ${await this.getAccessToken()}` };
    const response = await this.fetchFn(`${this.baseUrl}/chat-acompanhamento${path}`, dados ? {
      method: 'POST', headers: { ...authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
    } : { method: 'GET', headers: authorization });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (response.status === 403 || response.status === 404) throw new ConversaIndisponivelError();
    if (response.status === 409 && (await response.json() as { code?: string }).code === 'VINCULO_ENCERRADO') {
      throw new ConversaEncerradaError();
    }
    if (!response.ok) throw new Error('Não foi possível acessar a conversa.');
    return await response.json() as T;
  }
}
