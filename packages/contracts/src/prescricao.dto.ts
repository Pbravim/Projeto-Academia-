export interface IdentidadePrescricao {
  id: string;
  nome: string;
}

export interface VinculoPublicavel {
  id: string;
  aluno: IdentidadePrescricao;
  emailAluno: string;
  /** O vínculo está em Modo de consulta pela redução do limite de alunos ativos (#111): não recebe ficha nova. */
  emConsulta?: true;
}

export type TipoExercicioPrescrito = 'reps_load' | 'reps_only' | 'cardio' | 'hold';

/** Método de execução prescrito; ausente = execução normal. */
export type MetodoPrescrito = 'drop_set' | 'piramide' | 'rest_pause';

export interface ParametrosPrescricao {
  series?: number;
  /** Repetições alvo; com `repeticoesMax`, é o piso da faixa. */
  repeticoes?: number;
  /** Teto da faixa de repetições (ex.: 8 a 12). Exige `repeticoes` e é maior que ele. */
  repeticoesMax?: number;
  metodo?: MetodoPrescrito;
  /**
   * Bi-set, tri-set ou circuito: exercícios vizinhos na ficha com o mesmo número são feitos
   * em sequência, sem descanso entre eles. Cada grupo tem pelo menos dois exercícios.
   */
  grupo?: number;
  cargaKg?: number;
  duracaoSegundos?: number;
  descansoSegundos?: number;
}

export interface RecomendacaoPrescrita extends ParametrosPrescricao {
  exercicioId: string;
}

export interface ExercicioDePrescricao extends IdentidadePrescricao {
  tipo: TipoExercicioPrescrito;
  recomendacao?: ParametrosPrescricao;
  proprio?: boolean;
  instrucoes?: string;
  temMidia?: boolean;
}

export interface DetalhesExercicioPrescrito {
  exercicioId: string;
  instrucoes?: string;
  midiaId?: string;
}

/**
 * O que a ficha é e quando vale, gravado em cada versão. Ao publicar: ausente numa versão nova mantém o
 * valor da versão anterior (app antigo não apaga o que não conhece); `null` deixa sem valor.
 * Texto vazio vale como `null` só no objetivo; numa data é recusado.
 */
export interface DadosDaFicha {
  /** Para que serve a ficha, nas palavras do personal. Até 300 caracteres. */
  objetivo?: string | null;
  /** Primeiro dia da ficha, `AAAA-MM-DD`. Independente do fim. */
  vigenciaInicio?: string | null;
  /** Último dia da ficha, `AAAA-MM-DD`; nunca antes do início. */
  vigenciaFim?: string | null;
}

export interface PublicarPrescricao extends DadosDaFicha {
  id: string;
  vinculoId: string;
  nome: string;
  exercicioIds: string[];
  recomendacoes?: RecomendacaoPrescrita[];
  detalhesExercicios?: DetalhesExercicioPrescrito[];
}

export interface AtualizarPrescricao extends DadosDaFicha {
  versaoBase: number;
  nome: string;
  exercicioIds: string[];
  recomendacoes?: RecomendacaoPrescrita[];
  detalhesExercicios?: DetalhesExercicioPrescrito[];
}

export interface ArquivarPrescricao {
  arquivada: boolean;
}

export interface PrescricaoRecebida {
  id: string;
  vinculoId: string;
  autor: IdentidadePrescricao;
  aluno: IdentidadePrescricao;
  nome: string;
  versao: number;
  publicadaEm: string;
  objetivo?: string;
  /** Período da ficha, em datas `AAAA-MM-DD`. */
  vigenciaInicio?: string;
  vigenciaFim?: string;
  exercicios: ExercicioDePrescricao[];
  arquivada?: boolean;
  estadoRev?: number;
  retiradaEm?: string;
}

export interface IniciarSessaoPrescrita {
  id: string;
  versao?: number;
  iniciadaEm?: string;
}

export interface RegistroExercicioPrescrito {
  exercicioId: string;
  repeticoes?: number;
  cargaKg?: number;
  duracaoSegundos?: number;
}

export interface ConcluirSessaoPrescrita {
  registros: RegistroExercicioPrescrito[];
}

export interface SincronizarSessaoPrescrita extends ConcluirSessaoPrescrita {
  id: string;
  versao: number;
  iniciadaEm: string;
  concluidaEm: string;
}

export interface SessaoPrescritaRecebida {
  id: string;
  ficha: PrescricaoRecebida;
  iniciadaEm: string;
  concluidaEm: string | null;
  registros: RegistroExercicioPrescrito[];
}

export interface UltimaSessaoDoAcompanhamento {
  id: string;
  nomeFicha: string;
  concluidaEm: string;
}

export interface CargaDaSessao {
  sessaoId: string;
  concluidaEm: string;
  cargaMaximaKg: number;
}

export interface EvolucaoDeCarga {
  exercicioId: string;
  nome: string;
  cargas: CargaDaSessao[];
}

export interface ResumoDoAcompanhamento {
  /** Nulo quando ainda não existe proposta semanal. Conta os dias de treino da última proposta. */
  treinosPrevistos: number | null;
  treinosRealizados: number;
  ultimaSessao: UltimaSessaoDoAcompanhamento | null;
  evolucao: EvolucaoDeCarga[];
}
