import type { SessaoStatus, SessaoTreino } from '../entities/SessaoTreino';

export interface SessaoTreinoRepository {
  save(sessao: SessaoTreino): Promise<void>;
  findById(id: string): Promise<SessaoTreino | null>;
  findAtiva(): Promise<SessaoTreino | null>;
  delete(id: string): Promise<void>;
  /** Com `status`, só as sessões do treino naquela situação. */
  deleteByTreinoId(treinoId: string, status?: SessaoStatus): Promise<void>;
}
