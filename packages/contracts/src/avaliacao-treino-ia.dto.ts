import type { RespostaPerguntaIa } from './geracao-treino-ia.dto';
import type { ParametrosPrescricao, TipoExercicioPrescrito } from './prescricao.dto';

/** Avaliação de treino com IA (#136): a IA avalia as fichas e o histórico de sessões de um aluno. */
export interface AvaliarTreinoIa {
  /**
   * Identificador do pedido e chave de idempotência: gere um novo a cada pedido (inclusive ao
   * reenviar com as respostas) e repita o mesmo só nas novas tentativas do MESMO pedido.
   */
  id: string;
  vinculoId: string;
  /** O que o personal quer que a avaliação observe. */
  orientacoes?: string;
  respostas?: RespostaPerguntaIa[];
}

export type CategoriaProblemaAvaliacaoIa = 'volume' | 'progressao' | 'aderencia' | 'outro';

/** Problema encontrado na ficha ou no histórico. */
export interface ProblemaAvaliacaoIa {
  categoria: CategoriaProblemaAvaliacaoIa;
  descricao: string;
}

export type TipoAlteracaoPropostaIa = 'ajustar' | 'substituir' | 'adicionar' | 'remover';
export type EstadoPropostaAlteracaoIa = 'pendente' | 'aprovada' | 'rejeitada';

export interface ExercicioDaPropostaIa {
  id: string;
  nome: string;
  tipo: TipoExercicioPrescrito;
}

/**
 * Uma alteração proposta pela IA numa ficha do vínculo. Nada muda até o personal aprovar: a
 * aprovação publica uma nova versão da ficha em nome dele; a rejeição só registra a decisão.
 */
export interface PropostaAlteracaoIa {
  /** Posição da proposta no relatório, a partir de 1: identifica a proposta na decisão. */
  numero: number;
  prescricaoId: string;
  nomeFicha: string;
  tipo: TipoAlteracaoPropostaIa;
  /** Exercício da ficha que a proposta ajusta, substitui ou remove. */
  exercicio?: ExercicioDaPropostaIa;
  /** Exercício do catálogo do personal que entra na ficha (substituição ou adição). */
  novoExercicio?: ExercicioDaPropostaIa;
  /** Recomendação proposta para o exercício ajustado ou para o que entra. */
  recomendacao?: ParametrosPrescricao;
  justificativa: string;
  estado: EstadoPropostaAlteracaoIa;
  decididaEm?: string;
}

/** Avaliação concluída: consumiu um Crédito de IA. O relatório tem três partes. */
export interface AvaliacaoTreinoIaConcluida {
  id: string;
  vinculoId: string;
  estado: 'relatorio';
  concluidaEm: string;
  pontosFortes: string[];
  problemas: ProblemaAvaliacaoIa[];
  propostas: PropostaAlteracaoIa[];
}

/** Faltou informação essencial: a IA pergunta em vez de avaliar e nenhum crédito é consumido. */
export interface AvaliacaoTreinoIaComPerguntas {
  id: string;
  estado: 'perguntas';
  perguntas: string[];
}

export type ResultadoAvaliacaoTreinoIa = AvaliacaoTreinoIaConcluida | AvaliacaoTreinoIaComPerguntas;

export interface DecidirPropostaAlteracaoIa {
  decisao: 'aprovar' | 'rejeitar';
}

export type CodigoErroAvaliacaoTreinoIa =
  /** A Cota profissional de IA exige assinatura vigente (o Prazo de tolerância não vale). */
  | 'COTA_IA_SEM_ASSINATURA_VIGENTE'
  | 'COTA_IA_SEM_CREDITO'
  /** O mesmo pedido já está sendo processado. */
  | 'AVALIACAO_IA_EM_ANDAMENTO'
  /** O identificador já foi usado por outro pedido. */
  | 'AVALIACAO_IA_ID_REUTILIZADO'
  /** O vínculo não tem ficha vigente para avaliar. */
  | 'AVALIACAO_IA_SEM_FICHA'
  /** A IA falhou ou devolveu um relatório inutilizável; nenhum crédito foi consumido. */
  | 'IA_INDISPONIVEL'
  /** O pedido passa do tamanho que vai à IA, mesmo sem as sessões antigas; nada foi enviado nem consumido. */
  | 'IA_PEDIDO_GRANDE_DEMAIS'
  /** A ficha mudou (ou foi retirada) depois da avaliação: a proposta não é aplicada por cima. */
  | 'FICHA_ALTERADA_DESDE_A_AVALIACAO'
  /** A proposta já tem a decisão contrária registrada. */
  | 'PROPOSTA_IA_JA_DECIDIDA'
  /** O exercício proposto saiu do catálogo do personal. */
  | 'PROPOSTA_IA_NAO_APLICAVEL';
