/**
 * Campo `code` do 403 que o PERSONAL recebe ao tentar atender (mensagem, ficha, avaliação) um
 * vínculo que está em Modo de consulta pela redução do limite de alunos ativos. O aluno nunca
 * recebe este código: na conversa ele recebe o neutro `CONVERSA_SOMENTE_LEITURA` e, nas demais
 * ações recusadas, o neutro `ACOMPANHAMENTO_SOMENTE_LEITURA`.
 */
export type CodigoVinculoEmConsulta = 'VINCULO_EM_CONSULTA';

/**
 * Campo `code` do 403 que o ALUNO recebe ao aplicar dia de proposta, compartilhar sessões, uma
 * avaliação ou uma foto por item, aprovar canal de peça ou enviar o relatório de ciclo num vínculo em
 * Modo de consulta (limite de alunos reduzido, assinatura do personal vencida além da tolerância ou
 * transição do piloto). É neutro: não revela a conta do personal.
 */
export type CodigoAcompanhamentoSomenteLeitura = 'ACOMPANHAMENTO_SOMENTE_LEITURA';

/** Campo `code` do 400 da escolha prévia recusada. */
export type CodigoEscolhaVinculosAtivos = 'ESCOLHA_ACIMA_DO_LIMITE' | 'ESCOLHA_COM_VINCULO_INVALIDO' | 'ESCOLHA_SEM_REDUCAO_PROGRAMADA';

/** Vínculo não encerrado do personal, como a redução de capacidade o enxerga. */
export interface VinculoNaReducaoCapacidade {
  id: string;
  /** Nome do aluno. */
  nome: string | null;
  iniciadoEm: string;
  /** O vínculo está em Modo de consulta pela redução: dados preservados, só para leitura. */
  emConsulta: boolean;
  /** O personal escolheu previamente manter este vínculo ativo. */
  escolhido: boolean;
  /**
   * Situação prevista sob `limiteFuturo`: quem já está ativo fica à frente, depois os escolhidos e,
   * por fim, os vínculos mais antigos. Os demais passam ao (ou seguem em) Modo de consulta.
   */
  ativoNoLimiteFuturo: boolean;
}

/** Resultado da redução de capacidade e capacidade futura da conta do personal. */
export interface ConsultaReducaoCapacidade {
  /** Limite de alunos ativos em vigor; `null` sem cadastro profissional. */
  limiteAlunosAtivos: number | null;
  /**
   * Limite que passa a valer na próxima renovação, considerando os blocos adicionais cuja renovação
   * foi cancelada. Igual a `limiteAlunosAtivos` quando não há redução programada.
   */
  limiteFuturo: number | null;
  /** Quando a redução programada passa a valer (fim da vigência do primeiro bloco cancelado); `null` sem redução programada. */
  reducaoEm: string | null;
  /** Vínculos ativos de fato: não encerrados e fora do Modo de consulta. */
  vinculosAtivos: number;
  /** Vínculos em Modo de consulta pela redução; têm prioridade de reativação sobre a fila de novos aceites. */
  vinculosEmConsulta: number;
  /** Vínculos não encerrados, do mais antigo para o mais novo. */
  vinculos: VinculoNaReducaoCapacidade[];
}

/** Escolha prévia: substitui a anterior. Lista vazia desfaz a escolha (valem os mais antigos). */
export interface EscolherVinculosAtivos {
  vinculoIds: string[];
}
