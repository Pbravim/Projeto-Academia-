import type { ExercicioDePrescricao } from './prescricao.dto';
import type { DiaDaSemana } from './proposta-plano-semanal.dto';

/** Geração de treino com IA (#135): uma ficha isolada ou um conjunto de fichas com plano semanal. */
export type TipoGeracaoTreinoIa = 'ficha' | 'conjunto';

/** Resposta do personal a uma pergunta feita pela IA numa tentativa anterior. */
export interface RespostaPerguntaIa {
  pergunta: string;
  resposta: string;
}

export interface GerarTreinoIa {
  /**
   * Identificador do pedido e chave de idempotência: gere um novo a cada pedido (inclusive ao
   * reenviar com as respostas) e repita o mesmo só nas novas tentativas do MESMO pedido.
   */
  id: string;
  vinculoId: string;
  tipo: TipoGeracaoTreinoIa;
  /** Dias de treino por semana que o aluno tem disponíveis. */
  disponibilidadeDias?: number;
  duracaoSessaoMinutos?: number;
  equipamentos?: string;
  /** Orientações livres do personal para a proposta. */
  orientacoes?: string;
  respostas?: RespostaPerguntaIa[];
}

/** Mesma forma do conteúdo de uma ficha no editor de prescrição: o personal revisa, edita e publica. */
export interface FichaPropostaIa {
  nome: string;
  exercicios: ExercicioDePrescricao[];
}

export interface DiaPlanoPropostoIa {
  dia: DiaDaSemana;
  /** Posição da ficha em `fichas`; nulo é dia de descanso. */
  ficha: number | null;
}

export interface PropostaTreinoIa {
  /** Explicação curta da IA sobre a proposta. */
  resumo?: string;
  fichas: FichaPropostaIa[];
  /** Presente só no conjunto: os sete dias da semana. */
  plano?: DiaPlanoPropostoIa[];
}

/** Geração concluída: consumiu um Crédito de IA. Nada foi publicado; a proposta aguarda a revisão. */
export interface GeracaoTreinoIaConcluida {
  id: string;
  vinculoId: string;
  tipo: TipoGeracaoTreinoIa;
  estado: 'proposta';
  concluidaEm: string;
  proposta: PropostaTreinoIa;
}

/** Faltou informação essencial: a IA pergunta em vez de gerar e nenhum crédito é consumido. */
export interface GeracaoTreinoIaComPerguntas {
  id: string;
  estado: 'perguntas';
  perguntas: string[];
}

export type ResultadoGeracaoTreinoIa = GeracaoTreinoIaConcluida | GeracaoTreinoIaComPerguntas;

export type CodigoErroGeracaoTreinoIa =
  /** A Cota profissional de IA exige assinatura vigente (o Prazo de tolerância não vale). */
  | 'COTA_IA_SEM_ASSINATURA_VIGENTE'
  | 'COTA_IA_SEM_CREDITO'
  /** O mesmo pedido já está sendo processado. */
  | 'GERACAO_IA_EM_ANDAMENTO'
  /** O identificador já foi usado por outro pedido. */
  | 'GERACAO_IA_ID_REUTILIZADO'
  /** A IA falhou ou devolveu uma proposta inutilizável; nenhum crédito foi consumido. */
  | 'IA_INDISPONIVEL'
  /** O pedido passa do tamanho que vai à IA, mesmo sem as sessões antigas; nada foi enviado nem consumido. */
  | 'IA_PEDIDO_GRANDE_DEMAIS';
