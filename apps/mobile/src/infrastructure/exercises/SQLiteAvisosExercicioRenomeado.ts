import type { AvisosExercicioRenomeado, ExercicioRenomeado } from '../../domain/exercises/repositories/AvisosExercicioRenomeado';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

/** O nome antigo é gravado por `reservarNomeDoCatalogo` junto com a renomeação; some se o usuário trocar o nome de novo. */
export class SQLiteAvisosExercicioRenomeado implements AvisosExercicioRenomeado {
  private readonly ouvintes = new Set<() => void>();

  constructor(private readonly database: SQLiteDatabaseClient) {}

  async pendentes(): Promise<ExercicioRenomeado[]> {
    return this.database.getAll<ExercicioRenomeado>(
      `SELECT id AS exercicioId, nome_antes_do_catalogo AS nomeAntigo, name AS nomeNovo
       FROM exercises WHERE nome_antes_do_catalogo IS NOT NULL AND deleted_at IS NULL
       ORDER BY normalized_name`
    );
  }

  async dispensar(vistos: readonly ExercicioRenomeado[]): Promise<void> {
    for (const { exercicioId, nomeNovo } of vistos) {
      await this.database.run('UPDATE exercises SET nome_antes_do_catalogo = NULL WHERE id = ? AND name = ?', [exercicioId, nomeNovo]);
    }
  }

  acompanhar(aoMudar: () => void): () => void {
    this.ouvintes.add(aoMudar);
    return () => { this.ouvintes.delete(aoMudar); };
  }

  notificar(): void {
    this.ouvintes.forEach((ouvinte) => ouvinte());
  }
}
