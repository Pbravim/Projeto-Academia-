import type { DashboardRepository, ExercicioEvolucao } from '../../../domain/dashboard/repositories/DashboardRepository';

export type { ExercicioEvolucao };

interface Deps {
  dashboardRepository: DashboardRepository;
}

export class GetTreinoEvolucaoUseCase {
  constructor(private readonly deps: Deps) {}

  /** `null`: todos os exercícios, sem filtrar por treino. */
  async execute(treinoId: string | null): Promise<ExercicioEvolucao[]> {
    return this.deps.dashboardRepository.getEvolucaoExercicios(treinoId);
  }
}
