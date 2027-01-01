import type { SessaoExercicio } from '../entities/SessaoExercicio';
import type { SessaoStatus } from '../entities/SessaoTreino';

export interface SessaoExercicioRepository {
  save(sessaoExercicio: SessaoExercicio): Promise<void>;
  findById(id: string): Promise<SessaoExercicio | null>;
  findBySessaoIdAndExercicioId(sessaoId: string, exercicioId: string): Promise<SessaoExercicio | null>;
  listBySessaoId(sessaoId: string): Promise<SessaoExercicio[]>;
  countBySessaoId(sessaoId: string): Promise<number>;
  deleteBySessaoId(sessaoId: string): Promise<void>;
  deleteByExercicioId(exercicioId: string): Promise<void>;
  /** Tombstona os exercicios de TODAS as sessoes do treino (cascata do DeleteTreino). */
  /** Com `status`, só as sessões do treino naquela situação. */
  deleteByTreinoId(treinoId: string, status?: SessaoStatus): Promise<void>;
}
