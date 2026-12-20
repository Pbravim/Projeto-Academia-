import type { MotivoRecusaCotaProfissionalIa } from '@academia/contracts';

import { type EventoCobranca, projetarAssinatura } from '../assinatura-profissional/projecao-assinatura';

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
  /**
   * Chave de idempotência, única POR EXECUÇÃO: gere uma chave nova (um UUID, por exemplo) a cada
   * pedido do personal e repita a MESMA chave só nas novas tentativas desse mesmo pedido. A chave
   * nunca consome mais de um crédito e não perde a validade: depois de confirmada, ela responde
   * `ja-concluida` para sempre, inclusive em períodos seguintes. Não derive a chave de algo que se
   * repete (o aluno, a ficha, o dia), ou um pedido novo seria tomado por repetição de um antigo.
   */
  chave: string;
  /** Precisa ser a mesma em todas as tentativas da chave; se mudar, a reserva devolve `chave-de-outra-operacao`. */
  operacao: OperacaoCotaIa;
}

export type ResultadoReservaCotaIa =
  /** Crédito reservado: chame a IA e depois confirme ou libere com a mesma chave. */
  | { resultado: 'reservada'; expiraEm: Date }
  /** A mesma operação já tem uma reserva válida (pedido repetido ou concorrente). */
  | { resultado: 'em-andamento'; expiraEm: Date }
  /** A mesma execução já foi concluída e já consumiu o seu crédito, neste período ou em um anterior. */
  | { resultado: 'ja-concluida' }
  /**
   * A chave já pertence a uma execução de OUTRA operação (erro de quem chama: chave reutilizada).
   * Nada é reservado nem alterado; a execução gravada segue como estava.
   */
  | { resultado: 'chave-de-outra-operacao'; operacaoGravada: OperacaoCotaIa }
  | { resultado: 'recusada'; motivo: MotivoRecusaCotaProfissionalIa };

export interface ResultadoConfirmacaoCotaIa { resultado: 'confirmada' | 'reserva-inexistente' | 'reserva-liberada' }

/** `reserva-vencida`: a validade passou e o crédito pode já ter sido usado por outro pedido; nada é consumido. */
export interface ResultadoConfirmacaoVigenteCotaIa { resultado: ResultadoConfirmacaoCotaIa['resultado'] | 'reserva-vencida' }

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
 * Período da cota = vigência da assinatura. Vigente é estar DENTRO da vigência, nas duas pontas:
 * o prazo de tolerância depois do vencimento não concede IA (por isso esta regra não reaproveita
 * o acesso da área profissional), e um período que ainda não começou também não.
 */
export function periodoVigente(assinatura: VigenciaDaAssinatura | null, agora: Date): PeriodoDaCota | null {
  if (!assinatura?.vigenciaInicio || !assinatura.vigenciaFim) return null;
  if (assinatura.vigenciaInicio > agora || assinatura.vigenciaFim <= agora) return null;
  return { inicio: assinatura.vigenciaInicio, fim: assinatura.vigenciaFim, renovacaoCancelada: assinatura.canceladaEm !== null };
}

/** A assinatura gravada já aponta para um período pago que ainda não começou (renovação antecipada). */
export function comecaNoFuturo(assinatura: VigenciaDaAssinatura | null, agora: Date): boolean {
  return Boolean(assinatura?.vigenciaInicio && assinatura.vigenciaInicio > agora);
}

/**
 * Período em curso quando a renovação chegou antes da hora (as lojas cobram cerca de um dia antes
 * do vencimento): a assinatura gravada já mostra o período SEGUINTE, então o período em curso é
 * recalculado da história da conta sem os eventos cuja vigência ainda não começou. O saldo do
 * período atual continua valendo até o fim dele, e a cota nova só aparece quando o período novo
 * começa. Sem período em curso na história (primeira compra com início futuro), não há cota ainda.
 */
export function periodoEmCurso(historia: readonly EventoCobranca[], agora: Date): PeriodoDaCota | null {
  const jaComecados = historia.filter((evento) => !evento.vigenciaInicio || evento.vigenciaInicio <= agora);
  const periodo = periodoVigente(projetarAssinatura(jaComecados), agora);
  // Já existe um período seguinte pago: a renovação não está cancelada, mesmo que tenha estado antes.
  return periodo && { ...periodo, renovacaoCancelada: false };
}

export function chaveValida(chave: string): boolean {
  return chave.trim().length > 0 && chave.length <= TAMANHO_MAXIMO_CHAVE_COTA_IA;
}
