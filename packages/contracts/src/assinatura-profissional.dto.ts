/**
 * `cancelada`: a renovação foi cancelada, mas o acesso adquirido vale até `vigenciaFim`.
 * `expirada`: a vigência conhecida terminou (por evento do provedor ou pelo fim do período).
 */
export type EstadoAssinaturaProfissional = 'sem-assinatura' | 'ativa' | 'cancelada' | 'expirada';

/**
 * Acesso que a Assinatura profissional confere, derivado da vigência e do relógio do servidor.
 * `em-tolerancia`: Prazo de tolerância após o fim da vigência — o personal ainda atende
 * manualmente os alunos atuais; novos vínculos e uso de IA exigem renovação.
 * `em-consulta`: prazo encerrado — a área profissional fica em Modo de consulta até a renovação.
 */
export type AcessoAssinaturaProfissional = 'vigente' | 'em-tolerancia' | 'em-consulta';

/**
 * Campo `code` do erro 403 das operações suspensas pela assinatura.
 * `ASSINATURA_EM_CONSULTA`: atendimento suspenso (mensagens, fichas, avaliações) pelo Modo de consulta.
 * `ASSINATURA_EXIGE_RENOVACAO`: novos vínculos exigem renovação, já durante o Prazo de tolerância.
 */
export type CodigoSuspensaoAssinaturaProfissional = 'ASSINATURA_EM_CONSULTA' | 'ASSINATURA_EXIGE_RENOVACAO';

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
  /**
   * Ausente para a conta que nunca teve assinatura: sobre ela não incide tolerância nem consulta.
   * A exceção é o participante do piloto a partir do lançamento público (ver `transicaoPiloto`).
   */
  acesso?: AcessoAssinaturaProfissional;
  /**
   * Data-limite do Prazo de tolerância: fim da vigência + prazo da oferta ou, na transição do
   * piloto, lançamento público + o mesmo prazo. Presente junto com `acesso`.
   */
  toleranciaFim?: string;
  /**
   * `true` quando `acesso` e `toleranciaFim` vêm da transição do piloto para a oferta pública: a
   * conta participa do piloto, ainda não contratou a assinatura e o lançamento público já ocorreu.
   * Até `toleranciaFim` ela atende manualmente os alunos já ativos; depois, Modo de consulta até
   * contratar. Ausente nos demais casos.
   */
  transicaoPiloto?: true;
  /**
   * Capacidade da assinatura: vagas da oferta mais as dos blocos adicionais vigentes. Presente
   * junto com `acesso`. O limite em vigor continua em `limiteAlunosAtivos`.
   */
  capacidadeTotal?: number;
  /** Blocos adicionais de vagas vigentes; cada um soma `oferta.blocoAdicional.vagas`. Presente junto com `acesso`. */
  blocosAdicionais?: number;
  /** Limite de alunos ativos em vigor para a conta; `null` sem cadastro profissional. */
  limiteAlunosAtivos: number | null;
  /** Vínculos não encerrados da conta; inclui os que estão em Modo de consulta pela redução de capacidade. */
  vinculosAtivos: number;
  /**
   * Quantos dos `vinculosAtivos` estão em Modo de consulta pela redução do limite de alunos ativos
   * (#111). Ausente quando não há nenhum: os ativos de fato são `vinculosAtivos - vinculosEmConsulta`.
   */
  vinculosEmConsulta?: number;
  oferta: OfertaAssinaturaProfissional;
}
