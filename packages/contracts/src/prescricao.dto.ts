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

export interface ParametrosPrescricao {
  series?: number;
  repeticoes?: number;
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

export interface PublicarPrescricao {
  id: string;
  vinculoId: string;
  nome: string;
  exercicioIds: string[];
  recomendacoes?: RecomendacaoPrescrita[];
  detalhesExercicios?: DetalhesExercicioPrescrito[];
}

export interface AtualizarPrescricao {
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
