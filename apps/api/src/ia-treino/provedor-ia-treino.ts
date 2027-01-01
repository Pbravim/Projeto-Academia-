import type {
  CategoriaProblemaAvaliacaoIa, CircunferenciaAvaliacao, DiaDaSemana, ParametrosPrescricao, RespostaPerguntaIa, TesteAvaliacao,
  TipoAlteracaoPropostaIa, TipoExercicioPrescrito, TipoGeracaoTreinoIa,
} from '@academia/contracts';

/**
 * Porta do provedor de IA de treinos. A aplicação só conhece esta interface: o adaptador real
 * (`ProvedorIaTreinoChat`) entra por configuração, sem tocar nas regras de cota, de autorização ou
 * de revisão.
 *
 * A porta serve às duas operações de IA do personal: a Geração de treino com IA (#135),
 * `gerarTreino`, e a Avaliação de treino com IA (#136), `avaliarTreino`. As duas recebem o mesmo
 * `ContextoAlunoIa` e respondem com o mesmo envelope `RespostaIa`.
 *
 * Contrato de quem implementa:
 * - Use SOMENTE o que vem no pedido. O contexto já é o recorte autorizado pelo aluno naquele
 *   vínculo; não há identidade do aluno, fotos nem anexos nele, e o adaptador não busca mais nada.
 * - Faltando informação essencial, responda `informacao-insuficiente` com as perguntas, em vez de
 *   gerar ou avaliar. Isso não consome Crédito de IA.
 * - Falha (rede, limite, resposta ilegível) é exceção. A aplicação libera a reserva do crédito.
 * - Pedido que não cabe no provedor é `PedidoIaGrandeDemaisError`, lançado ANTES de qualquer envio.
 * - Responda bem antes da validade da reserva do crédito (15 minutos); a aplicação desiste antes.
 */
export interface ProvedorIaTreino {
  gerarTreino(pedido: PedidoGeracaoTreinoIa): Promise<RespostaIa<PropostaTreinoGerada>>;
  avaliarTreino(pedido: PedidoAvaliacaoTreinoIa): Promise<RespostaIa<RelatorioAvaliacaoGerado>>;
}

/** O pedido passa do tamanho que vai ao provedor e não há o que cortar: tentar de novo não resolve. */
export class PedidoIaGrandeDemaisError extends Error {
  constructor(caracteres: number, maximo: number) {
    super(`pedido à IA grande demais: ${caracteres} de ${maximo} caracteres, nada foi enviado`);
  }
}

export const PROVEDOR_IA_TREINO = Symbol('PROVEDOR_IA_TREINO');

/** Envelope comum às operações: ou o resultado, ou as perguntas pelo que falta. */
export type RespostaIa<T> =
  | { tipo: 'concluida'; resultado: T }
  | { tipo: 'informacao-insuficiente'; perguntas: string[] };

export interface ExercicioDoContextoIa {
  exercicioId: string;
  nome: string;
  tipo: TipoExercicioPrescrito;
  recomendacao?: ParametrosPrescricao;
}

export interface FichaDoContextoIa {
  nome: string;
  exercicios: ExercicioDoContextoIa[];
}

export interface RegistroDoContextoIa {
  exercicioId: string;
  repeticoes?: number;
  cargaKg?: number;
  duracaoSegundos?: number;
}

export interface SessaoDoContextoIa {
  concluidaEm: string;
  nomeFicha: string;
  exercicios: { exercicioId: string; nome: string }[];
  registros: RegistroDoContextoIa[];
}

/** Avaliação do personal, só com os campos de texto e medidas. Fotos nunca entram. */
export interface AvaliacaoDoContextoIa {
  data: string;
  objetivos?: string;
  experiencia?: string;
  limitacoes?: string;
  observacoes?: string;
  pesoKg?: number;
  alturaCm?: number;
  circunferencias: CircunferenciaAvaliacao[];
  testes: TesteAvaliacao[];
}

/**
 * Dados do aluno que a IA pode considerar, já recortados pelo que ele autorizou NAQUELE vínculo
 * (decisão 15 da descoberta). Não traz nome, e-mail nem identificador do aluno ou do vínculo.
 */
export interface ContextoAlunoIa {
  /** Fichas vigentes que este personal prescreveu no vínculo. */
  fichas: FichaDoContextoIa[];
  /** Sessões concluídas das fichas do vínculo e as que o aluno autorizou (período e retorno), da mais recente para a mais antiga. */
  historico: SessaoDoContextoIa[];
  /** Avaliações publicadas no vínculo e as que o aluno compartilhou com ele, da mais recente para a mais antiga. */
  avaliacoes: AvaliacaoDoContextoIa[];
}

export interface ExercicioDoCatalogoIa {
  id: string;
  nome: string;
  tipo: TipoExercicioPrescrito;
  grupoMuscular: string;
  equipamento?: string;
  /** Exercício do catálogo próprio do personal. */
  proprio?: boolean;
}

/** O que o personal informou no pedido. O que ele não informou vem ausente: cabe à IA perguntar. */
export interface PreferenciasGeracaoIa {
  disponibilidadeDias?: number;
  duracaoSessaoMinutos?: number;
  equipamentos?: string;
  orientacoes?: string;
  respostas: RespostaPerguntaIa[];
}

export interface PedidoGeracaoTreinoIa {
  tipo: TipoGeracaoTreinoIa;
  preferencias: PreferenciasGeracaoIa;
  contexto: ContextoAlunoIa;
  /** Exercícios que a proposta pode usar: o catálogo global e o próprio do personal. */
  catalogo: ExercicioDoCatalogoIa[];
  /**
   * Quantas perguntas o provedor ainda pode fazer neste pedido. Zero: tem de concluir com o que
   * recebeu; perguntar além do limite é tratado como falha.
   */
  maximoPerguntas: number;
}

export interface ExercicioGerado extends ParametrosPrescricao {
  exercicioId: string;
}

export interface FichaGerada {
  nome: string;
  exercicios: ExercicioGerado[];
}

/** Saída crua do provedor. A aplicação valida tudo contra o catálogo antes de entregar ao personal. */
export interface PropostaTreinoGerada {
  resumo?: string;
  fichas: FichaGerada[];
  /** Só no conjunto: sete dias, cada um apontando a posição de uma ficha ou descanso (nulo). */
  plano?: { dia: DiaDaSemana; ficha: number | null }[];
}

/** O que o personal informou no pedido de avaliação. */
export interface PreferenciasAvaliacaoIa {
  orientacoes?: string;
  respostas: RespostaPerguntaIa[];
}

export interface PedidoAvaliacaoTreinoIa {
  preferencias: PreferenciasAvaliacaoIa;
  /** As fichas avaliadas são `contexto.fichas`; as propostas de alteração as apontam pela posição. */
  contexto: ContextoAlunoIa;
  /** Exercícios que uma proposta pode trazer para a ficha: o catálogo global e o próprio do personal. */
  catalogo: ExercicioDoCatalogoIa[];
  /** Quantas perguntas o provedor ainda pode fazer neste pedido (ver `PedidoGeracaoTreinoIa`). */
  maximoPerguntas: number;
}

/**
 * Uma alteração numa ficha de `contexto.fichas`. Cada proposta toca UM exercício, para o personal
 * aprovar ou rejeitar cada uma em separado:
 * - `ajustar`: nova recomendação para `exercicioId`, que já está na ficha;
 * - `substituir`: `exercicioId` sai e `novoExercicioId` (do catálogo) entra no lugar;
 * - `adicionar`: `novoExercicioId` (do catálogo) entra no fim da ficha;
 * - `remover`: `exercicioId` sai da ficha.
 * Duas propostas não tocam o mesmo exercício da mesma ficha.
 */
export interface PropostaAlteracaoGerada extends ParametrosPrescricao {
  /** Posição da ficha em `contexto.fichas`. */
  ficha: number;
  tipo: TipoAlteracaoPropostaIa;
  exercicioId?: string;
  novoExercicioId?: string;
  justificativa: string;
}

/** Saída crua do provedor para a avaliação. A aplicação valida tudo antes de entregar ao personal. */
export interface RelatorioAvaliacaoGerado {
  pontosFortes: string[];
  /** Problemas na ficha e no histórico: volume por grupo muscular, progressão e aderência. */
  problemas: { categoria: CategoriaProblemaAvaliacaoIa; descricao: string }[];
  propostas: PropostaAlteracaoGerada[];
}
