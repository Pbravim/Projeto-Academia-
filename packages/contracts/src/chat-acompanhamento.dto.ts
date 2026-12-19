import type { PapelNoVinculo } from './vinculo-acompanhamento.dto';

export interface EnviarMensagemAcompanhamento {
  tentativaId: string;
  texto: string;
}

export type TipoAnexoMensagemAcompanhamento = 'image/jpeg' | 'image/png' | 'application/pdf';

/** Metadados de um anexo privado. Os bytes só saem pela rota autenticada do anexo. */
export interface AnexoMensagemAcompanhamento {
  tipo: TipoAnexoMensagemAcompanhamento;
  tamanho: number;
}

export interface MensagemAcompanhamento {
  id: string;
  autor: PapelNoVinculo;
  /** Em mensagem com anexo traz só uma descrição genérica do tipo. */
  texto: string;
  enviadaEm: string;
  removidaEm?: string | null;
  /** Ausente em mensagens de texto e em mensagens removidas. */
  anexo?: AnexoMensagemAcompanhamento;
}

export interface PaginaConversaAcompanhamento {
  estado: 'ativo' | 'encerrado';
  podeEnviar: boolean;
  /**
   * Presente quando o envio está suspenso porque a Assinatura profissional do personal entrou em
   * Modo de consulta; as duas partes seguem lendo a conversa.
   */
  motivoSomenteLeitura?: 'ASSINATURA_EM_CONSULTA';
  mensagens: MensagemAcompanhamento[];
  anterior: string | null;
}

export interface HistoricoConversaAcompanhamento {
  vinculoId: string;
  nomePersonal: string | null;
  iniciadoEm: string;
}
