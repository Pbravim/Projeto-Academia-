import type { TipoAnexoMensagemAcompanhamento } from '@academia/contracts';

/** Teto decimal, igual ao do servidor. */
export const LIMITE_ANEXO_CHAT_BYTES = 20_000_000;

/** Cópia privada do arquivo escolhido, mantida no cache da conta e da conversa durante a tentativa. */
export interface ArquivoAnexoLocal {
  uri: string;
  tipo: TipoAnexoMensagemAcompanhamento;
  tamanho: number;
}

export class AnexoInvalidoError extends Error {
  constructor(readonly motivo: 'tipo' | 'tamanho') {
    super(motivo === 'tipo' ? 'Formato de anexo não suportado.' : 'Anexo acima de 20 MB.');
  }
}

export interface TransmissaoAnexo {
  url: string;
  token: string;
  tentativaId: string;
  arquivo: ArquivoAnexoLocal;
  aoProgredir?: (fracao: number) => void;
}

/** Porta para seleção, envio e abertura de anexos fora do JS (pickers, cache privado e visualizador do sistema). */
export interface AnexosChatLocais {
  /** Devolve `null` quando a seleção é cancelada; lança {@link AnexoInvalidoError} para formato/tamanho. */
  escolher(origem: 'foto' | 'pdf', vinculoId: string): Promise<ArquivoAnexoLocal | null>;
  descartar(arquivo: ArquivoAnexoLocal): void;
  transmitir(pedido: TransmissaoAnexo): Promise<{ status: number; corpo: string }>;
  abrirTemporario(vinculoId: string, tipo: TipoAnexoMensagemAcompanhamento, bytes: Uint8Array): { uri: string; apagar(): void };
  compartilharPdf(vinculoId: string, bytes: Uint8Array): Promise<void>;
}

export function anexoPermitido(tipo: string | null | undefined, tamanho: number | null | undefined): TipoAnexoMensagemAcompanhamento {
  const normalizado = tipo?.toLowerCase();
  if (normalizado !== 'image/jpeg' && normalizado !== 'image/png' && normalizado !== 'application/pdf') throw new AnexoInvalidoError('tipo');
  if (!tamanho || tamanho > LIMITE_ANEXO_CHAT_BYTES) throw new AnexoInvalidoError('tamanho');
  return normalizado;
}
