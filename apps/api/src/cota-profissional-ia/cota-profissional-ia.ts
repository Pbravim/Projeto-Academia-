import type { MotivoRecusaCotaProfissionalIa } from '@academia/contracts';

export type OperacaoCotaIa = 'GERACAO_TREINO' | 'AVALIACAO_TREINO';

/** Por que a operação terminou sem consumir crédito. */
export type MotivoLiberacaoCotaIa = 'FALHA' | 'INFORMACAO_INSUFICIENTE';

/**
 * Por quanto tempo uma reserva sem confirmação nem liberação segura o crédito. Depois disso ela
 * deixa de contar sozinha, sem limpeza. Quem chama a IA deve usar um tempo limite menor que este.
 */
export const VALIDADE_RESERVA_COTA_IA_MS = 15 * 60_000;

export const TAMANHO_MAXIMO_CHAVE_COTA_IA = 200;

export interface PedidoReservaCotaIa {
  /** Conta do personal: a cota é da assinatura profissional dele, nunca do aluno atendido. */
  userId: string;
  /** Chave de idempotência da operação; a mesma chave nunca consome mais de um crédito. */
  chave: string;
  operacao: OperacaoCotaIa;
}

export type ResultadoReservaCotaIa =
  /** Crédito reservado: chame a IA e depois confirme ou libere com a mesma chave. */
  | { resultado: 'reservada'; expiraEm: Date }
  /** A mesma operação já tem uma reserva válida (pedido repetido ou concorrente). */
  | { resultado: 'em-andamento'; expiraEm: Date }
  /** A mesma operação já foi concluída e já consumiu o seu crédito. */
  | { resultado: 'ja-concluida' }
  | { resultado: 'recusada'; motivo: MotivoRecusaCotaProfissionalIa };

export interface ResultadoConfirmacaoCotaIa { resultado: 'confirmada' | 'reserva-inexistente' | 'reserva-liberada' }

export interface ResultadoLiberacaoCotaIa { resultado: 'liberada' | 'reserva-inexistente' | 'ja-confirmada' }

export interface VigenciaDaAssinatura {
  vigenciaInicio: Date | null;
  vigenciaFim: Date | null;
  canceladaEm: Date | null;
}

export interface PeriodoDaCota {
  inicio: Date;
  fim: Date;
  renovacaoCancelada: boolean;
}

/**
 * Período da cota = vigência da assinatura. Vigente é estar DENTRO da vigência: o prazo de
 * tolerância depois do vencimento não concede IA, por isso esta regra não reaproveita o
 * acesso da área profissional.
 */
export function periodoVigente(assinatura: VigenciaDaAssinatura | null, agora: Date): PeriodoDaCota | null {
  if (!assinatura?.vigenciaInicio || !assinatura.vigenciaFim || assinatura.vigenciaFim <= agora) return null;
  return { inicio: assinatura.vigenciaInicio, fim: assinatura.vigenciaFim, renovacaoCancelada: assinatura.canceladaEm !== null };
}

export function chaveValida(chave: string): boolean {
  return chave.trim().length > 0 && chave.length <= TAMANHO_MAXIMO_CHAVE_COTA_IA;
}
