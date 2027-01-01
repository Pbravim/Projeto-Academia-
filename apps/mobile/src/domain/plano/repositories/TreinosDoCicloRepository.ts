import type { ExercicioEvolucao } from '../../dashboard/repositories/DashboardRepository';

export interface TreinosDoCiclo {
  /** Sessões finalizadas e não arquivadas, com ou sem carga registrada. */
  sessoes: { dataHoraInicio: string }[];
  /** Séries válidas com carga e repetições, por exercício, sem limite de sessões. */
  exercicios: ExercicioEvolucao[];
}

export interface TreinosDoCicloRepository {
  /** Tudo o que foi treinado a partir de um instante (ISO), de qualquer treino e das sessões livres. */
  desde(inicioIso: string): Promise<TreinosDoCiclo>;
}
