/**
 * `cancelada`: a renovação foi cancelada, mas o acesso adquirido vale até `vigenciaFim`.
 * `expirada`: a vigência conhecida terminou (por evento do provedor ou pelo fim do período).
 */
export type EstadoAssinaturaProfissional = 'sem-assinatura' | 'ativa' | 'cancelada' | 'expirada';

export type PeriodicidadeAssinaturaProfissional = 'mensal';

export interface ItemOfertaAssinaturaProfissional {
  /** Preço por período, em centavos da `moeda` da oferta. */
  precoCentavos: number;
  /** Vagas de alunos ativos que o item concede. */
  vagas: number;
}

/** Oferta vigente, lida da configuração do servidor; o app nunca fixa esses valores. */
export interface OfertaAssinaturaProfissional {
  /** Código ISO 4217. */
  moeda: string;
  periodicidade: PeriodicidadeAssinaturaProfissional;
  assinatura: ItemOfertaAssinaturaProfissional;
  blocoAdicional: ItemOfertaAssinaturaProfissional;
}

export interface ConsultaAssinaturaProfissional {
  estado: EstadoAssinaturaProfissional;
  vigenciaInicio: string | null;
  vigenciaFim: string | null;
  /** Limite de alunos ativos em vigor para a conta; `null` sem cadastro profissional. */
  limiteAlunosAtivos: number | null;
  vinculosAtivos: number;
  oferta: OfertaAssinaturaProfissional;
}
