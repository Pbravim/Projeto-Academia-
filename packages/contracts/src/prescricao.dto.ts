export interface IdentidadePrescricao {
  id: string;
  nome: string;
}

export interface VinculoPublicavel {
  id: string;
  aluno: IdentidadePrescricao;
  emailAluno: string;
}

export type TipoExercicioPrescrito = 'reps_load' | 'reps_only' | 'cardio' | 'hold';

export interface ExercicioDePrescricao extends IdentidadePrescricao {
  tipo: TipoExercicioPrescrito;
}

export interface PublicarPrescricao {
  id: string;
  vinculoId: string;
  nome: string;
  exercicioIds: string[];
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
