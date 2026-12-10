import type { EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import type { ChatPushNotifications } from './ChatPushNotifications';

export class ConversaIndisponivelError extends Error {}
export class ConversaEncerradaError extends Error {}
export class PrazoRemocaoExpiradoError extends Error {}

export class ChatAcompanhamentoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly push?: ChatPushNotifications,
  ) {}

  habilitarNotificacoes() { return this.push?.habilitar() ?? Promise.resolve(false); }
  revogarPushAntesDoLogout() { return this.push?.revogarAntesDoLogout() ?? Promise.resolve(); }
  aoAbrirNotificacao(onOpen: () => void) { this.push?.aoAbrirNotificacao(onOpen); }

  consultar(papel: PapelNoVinculo, vinculoId: string, anterior?: string) {
    const pagina = anterior ? `?anterior=${encodeURIComponent(anterior)}` : '';
    return this.request<PaginaConversaAcompanhamento>(`/${papel}/${encodeURIComponent(vinculoId)}${pagina}`);
  }

  enviar(papel: PapelNoVinculo, vinculoId: string, dados: EnviarMensagemAcompanhamento) {
    return this.request<MensagemAcompanhamento>(`/${papel}/${encodeURIComponent(vinculoId)}`, dados);
  }

  remover(papel: PapelNoVinculo, vinculoId: string, mensagemId: string) {
    return this.request<MensagemAcompanhamento>(`/${papel}/${encodeURIComponent(vinculoId)}/mensagens/${encodeURIComponent(mensagemId)}`, undefined, 'DELETE');
  }

  historicos() {
    return this.request<HistoricoConversaAcompanhamento[]>('/historicos');
  }

  private async request<T>(path: string, dados?: EnviarMensagemAcompanhamento, method?: 'DELETE'): Promise<T> {
    const authorization = { Authorization: `Bearer ${await this.getAccessToken()}` };
    const response = await this.fetchFn(`${this.baseUrl}/chat-acompanhamento${path}`, dados ? {
      method: 'POST', headers: { ...authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
    } : { method: method ?? 'GET', headers: authorization });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (response.status === 403 || response.status === 404) throw new ConversaIndisponivelError();
    if (response.status === 409) {
      const { code } = await response.json() as { code?: string };
      if (code === 'VINCULO_ENCERRADO') throw new ConversaEncerradaError();
      if (code === 'JANELA_REMOVER_EXPIRADA') throw new PrazoRemocaoExpiradoError();
    }
    if (!response.ok) throw new Error('Não foi possível acessar a conversa.');
    return await response.json() as T;
  }
}
