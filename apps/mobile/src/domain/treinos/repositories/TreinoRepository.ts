import type { Treino } from '../entities/Treino';

export interface TreinoRepository {
  save(treino: Treino): Promise<void>;
  list(): Promise<Treino[]>;
  findById(id: string): Promise<Treino | null>;
  setArquivado(id: string, arquivado: boolean, instante: string): Promise<boolean>;
  delete(id: string): Promise<void>;
}
