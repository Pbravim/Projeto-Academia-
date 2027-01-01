import type {
  EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo,
  TipoAnexoMensagemAcompanhamento,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { enviarRenovando, type RenovacaoDeToken } from '../../application/auth/buscaAutenticada';

import type { AnexosChatLocais, ArquivoAnexoLocal } from './AnexosChat';
import type { ChatPushNotifications } from './ChatPushNotifications';

export class ConversaIndisponivelError extends Error {}
export class ConversaEncerradaError extends Error {}
export class PrazoRemocaoExpiradoError extends Error {}
/** O servidor recusou o arquivo (formato, tamanho ou tentativa usada com outro conteúdo): reenviar não muda o resultado. */
export class AnexoRecusadoError extends Error {}

export class ChatAcompanhamentoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly push?: ChatPushNotifications,
    private readonly anexos?: AnexosChatLocais,
    /** O anexo sai por um envio nativo, que não passa por `fetchFn`: a renovação após o 401 é feita aqui. */
    private readonly sessao: RenovacaoDeToken = { renovarRecusado: async () => null },
  ) {}

  /** Recursos locais de anexo; ausentes quando a plataforma não oferece pickers e cache privado. */
  get anexosLocais() { return this.anexos; }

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

  async enviarAnexo(papel: PapelNoVinculo, vinculoId: string, tentativaId: string, arquivo: ArquivoAnexoLocal, aoProgredir?: (fracao: number) => void) {
    const { anexos } = this;
    if (!anexos) throw new AnexoRecusadoError('Anexos indisponíveis neste dispositivo.');
    const { status, corpo } = await enviarRenovando(this.sessao, await this.getAccessToken(), (token) => anexos.transmitir({
      url: `${this.baseUrl}/chat-acompanhamento/${papel}/${encodeURIComponent(vinculoId)}/anexos`,
      token, tentativaId, arquivo, aoProgredir,
    }));
    return await this.interpretar<MensagemAcompanhamento>(new Response(corpo, { status }), true);
  }

  async abrirAnexo(papel: PapelNoVinculo, vinculoId: string, mensagemId: string) {
    const path = `/${papel}/${encodeURIComponent(vinculoId)}/mensagens/${encodeURIComponent(mensagemId)}/anexo`;
    const response = await this.fetchFn(`${this.baseUrl}/chat-acompanhamento${path}`, {
      method: 'GET', headers: { Authorization: `Bearer ${await this.getAccessToken()}` },
    });
    return await this.interpretar(response, false, async (resposta) => {
      const tipo = resposta.headers.get('Content-Type')?.split(';')[0].trim();
      if (tipo !== 'image/jpeg' && tipo !== 'image/png' && tipo !== 'application/pdf') throw new Error('Formato de anexo inválido.');
      return { tipo: tipo as TipoAnexoMensagemAcompanhamento, bytes: new Uint8Array(await resposta.arrayBuffer()) };
    });
  }

  historicos() {
    return this.request<HistoricoConversaAcompanhamento[]>('/historicos');
  }

  private async request<T>(path: string, dados?: EnviarMensagemAcompanhamento, method?: 'DELETE'): Promise<T> {
    const authorization = { Authorization: `Bearer ${await this.getAccessToken()}` };
    const response = await this.fetchFn(`${this.baseUrl}/chat-acompanhamento${path}`, dados ? {
      method: 'POST', headers: { ...authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
    } : { method: method ?? 'GET', headers: authorization });
    return await this.interpretar<T>(response);
  }

  private async interpretar<T>(
    response: Response, anexo = false, ler: (response: Response) => Promise<T> = async (resposta) => await resposta.json() as T,
  ): Promise<T> {
    if (!response.ok) throw await erroDaResposta(response, anexo);
    return await ler(response);
  }
}

const errosPorStatus: Record<number, () => Error> = {
  401: () => new NotAuthenticatedError(),
  403: () => new ConversaIndisponivelError(),
  404: () => new ConversaIndisponivelError(),
};

const errosPorCodigo: Record<string, () => Error> = {
  VINCULO_ENCERRADO: () => new ConversaEncerradaError(),
  JANELA_REMOVER_EXPIRADA: () => new PrazoRemocaoExpiradoError(),
};

/** Traduz uma resposta de erro. Recusa de anexo (400, 413, tentativa em conflito) não adianta reenviar. */
async function erroDaResposta(response: Response, anexo: boolean): Promise<Error> {
  if (anexo && (response.status === 400 || response.status === 413)) return new AnexoRecusadoError();
  const porStatus = errosPorStatus[response.status];
  if (porStatus) return porStatus();
  if (response.status === 409) {
    const { code } = await response.json() as { code?: string };
    if (code && Object.hasOwn(errosPorCodigo, code)) return errosPorCodigo[code]();
    if (anexo && code === 'TENTATIVA_EM_CONFLITO') return new AnexoRecusadoError();
  }
  return new Error('Não foi possível acessar a conversa.');
}
