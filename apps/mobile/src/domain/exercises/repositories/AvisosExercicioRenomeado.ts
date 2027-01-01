/** Exercício do usuário que mudou de nome porque o catálogo ganhou um com o nome dele (#277). */
export interface ExercicioRenomeado {
  exercicioId: string;
  nomeAntigo: string;
  nomeNovo: string;
}

export interface AvisosExercicioRenomeado {
  /** Os que o usuário ainda não dispensou e que continuam com o nome avisado. */
  pendentes(): Promise<ExercicioRenomeado[]>;
  /** Só os que estavam na tela: um que surgiu depois continua pendente. */
  dispensar(vistos: readonly ExercicioRenomeado[]): Promise<void>;
  /** Avisa quando a carga do catálogo termina; devolve como cancelar. */
  acompanhar(aoMudar: () => void): () => void;
}
