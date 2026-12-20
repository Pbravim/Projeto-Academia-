/**
 * Por que um pedido de IA do personal é recusado antes de chegar ao provedor.
 * `sem-assinatura-vigente`: não há assinatura profissional dentro da vigência (o prazo de
 * tolerância não conta: o uso de IA exige renovação). `sem-credito`: a cota do período acabou.
 */
export type MotivoRecusaCotaProfissionalIa = 'sem-assinatura-vigente' | 'sem-credito';

/** Saldo da Cota profissional de IA do personal, sempre calculado pelo servidor. */
export interface ConsultaCotaProfissionalIa {
  /** Motivo pelo qual um pedido de IA seria recusado agora; `null` quando há crédito disponível. */
  recusa: MotivoRecusaCotaProfissionalIa | null;
  /** Créditos de IA que a assinatura concede a cada período de vigência (configuração do servidor). */
  creditosPorPeriodo: number;
  /** Créditos ainda disponíveis no período; operações em andamento já estão descontadas. */
  saldo: number;
  /** Fim do período vigente; `null` sem assinatura vigente. O saldo não passa para o período seguinte. */
  periodoFim: string | null;
  /** Data em que a cota renova; `null` sem assinatura vigente ou com a renovação cancelada. */
  proximaRenovacao: string | null;
}
