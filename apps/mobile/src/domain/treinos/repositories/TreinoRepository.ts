import type { Treino } from '../entities/Treino';

export interface TreinoRepository {
  save(treino: Treino): Promise<void>;
  list(): Promise<Treino[]>;
  findById(id: string): Promise<Treino | null>;
  setArquivado(id: string, arquivado: boolean, updatedAt: string): Promise<void>;
  delete(id: string): Promise<void>;
}
