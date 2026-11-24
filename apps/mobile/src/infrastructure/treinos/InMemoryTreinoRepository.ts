import { Treino } from '../../domain/treinos/entities/Treino';
import type { TreinoRepository } from '../../domain/treinos/repositories/TreinoRepository';

export class InMemoryTreinoRepository implements TreinoRepository {
  private readonly treinosById = new Map<string, Treino>();

  async save(treino: Treino): Promise<void> {
    const props = treino.toPrimitives();
    const existing = this.treinosById.get(props.id);
    if (existing) {
      delete props.arquivado;
      if (existing.toPrimitives().arquivado) props.arquivado = true;
    }
    this.treinosById.set(props.id, Treino.restore(props));
  }

  async list(): Promise<Treino[]> {
    return Array.from(this.treinosById.values()).sort((a, b) =>
      a.toPrimitives().name.localeCompare(b.toPrimitives().name)
    );
  }

  async findById(id: string): Promise<Treino | null> {
    return this.treinosById.get(id) ?? null;
  }

  async setArquivado(id: string, arquivado: boolean, updatedAt: string): Promise<boolean> {
    const props = this.treinosById.get(id)?.toPrimitives();
    if (!props) return false;
    if ((props.arquivado === true) === arquivado) return true;
    if (arquivado) props.arquivado = true;
    else delete props.arquivado;
    this.treinosById.set(id, Treino.restore({ ...props, updatedAt }));
    return true;
  }

  async delete(id: string): Promise<void> {
    this.treinosById.delete(id);
  }
}
