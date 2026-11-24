import type { TreinoSyncRow } from '@academia/contracts';

import { Treino, type TreinoPrimitives } from '../../domain/treinos/entities/Treino';
import type { TreinoRepository } from '../../domain/treinos/repositories/TreinoRepository';
import { nowIso } from '../../shared/utils/syncStamp';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface TreinoRow {
  id: string;
  name: string;
  objetivo: string | null;
  created_at: string;
  updated_at: string;
  arquivado: number;
}

export class SQLiteTreinoRepository implements TreinoRepository {
  constructor(private readonly database: SQLiteDatabaseClient) {}

  async save(treino: Treino): Promise<void> {
    const p = treino.toPrimitives();

    await this.database.run(
      `INSERT INTO treinos (id, name, objetivo, created_at, updated_at, arquivado, deleted_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 1)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         objetivo = excluded.objetivo,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = NULL,
         dirty = 1`,
      [p.id, p.name, p.objetivo, p.createdAt, p.updatedAt, Number(p.arquivado === true)]
    );
  }

  async list(): Promise<Treino[]> {
    const rows = await this.database.getAll<TreinoRow>(
      'SELECT id, name, objetivo, created_at, updated_at, arquivado FROM treinos WHERE deleted_at IS NULL ORDER BY name ASC'
    );

    return rows.map((row) => Treino.restore(mapRowToPrimitives(row)));
  }

  async findById(id: string): Promise<Treino | null> {
    const row = await this.database.getFirst<TreinoRow>(
      'SELECT id, name, objetivo, created_at, updated_at, arquivado FROM treinos WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [id]
    );

    return row ? Treino.restore(mapRowToPrimitives(row)) : null;
  }

  async setArquivado(id: string, arquivado: boolean, instante: string): Promise<boolean> {
    const value = Number(arquivado);
    const changes = await this.database.runWithChanges(
      `UPDATE treinos SET arquivado = ?, arquivamento_atualizado_em = ?, dirty = 1, arquivado_dirty = 1
       WHERE id = ? AND deleted_at IS NULL AND arquivado <> ?`,
      [value, instante, id, value]
    );
    return changes > 0 || (await this.findById(id)) !== null;
  }

  async delete(id: string): Promise<void> {
    await this.database.run(
      'UPDATE treinos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [nowIso(), nowIso(), id]
    );
  }

  async getDirty(): Promise<TreinoSyncRow[]> {
    const rows = await this.database.getAll<TreinoRow & {
      deleted_at: string | null;
      arquivado_dirty: number;
      arquivamento_atualizado_em: string | null;
    }>(
      `SELECT id, name, objetivo, created_at, updated_at, arquivado, arquivado_dirty, arquivamento_atualizado_em, deleted_at
       FROM treinos WHERE dirty = 1`
    );
    // Só envia o estado quando houve uma ação de arquivar ou restaurar neste aparelho.
    return rows.map((r) => ({
      id: r.id, name: r.name, objetivo: r.objetivo,
      createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at,
      ...(r.arquivado_dirty === 1 ? {
        arquivado: r.arquivado === 1,
        arquivamentoAtualizadoEm: r.arquivamento_atualizado_em,
      } : {}),
    }));
  }

  async applyServerRows(rows: TreinoSyncRow[]): Promise<void> {
    for (const r of rows) {
      // Guarda LWW no cliente: uma linha local dirty com updated_at mais novo
      // (edicao feita durante o round-trip do push) nunca e sobrescrita pelo
      // echo-back — ela continua dirty e vai no proximo push.
      await this.database.run(
        `INSERT INTO treinos (id, name, objetivo, created_at, updated_at, deleted_at, dirty, server_rev)
         VALUES (?, ?, ?, ?, ?, ?, 0, 1)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           objetivo = excluded.objetivo,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           dirty = treinos.arquivado_dirty,
           server_rev = 1
         WHERE treinos.dirty = 0 OR treinos.updated_at IS NULL OR excluded.updated_at >= treinos.updated_at`,
        [r.id, r.name, r.objetivo, r.createdAt, r.updatedAt, r.deletedAt]
      );
      await this.applyArquivamento(r);
    }
  }

  private async applyArquivamento(row: TreinoSyncRow): Promise<void> {
    if (typeof row.arquivado !== 'boolean') return;
    const instante = row.arquivamentoAtualizadoEm === undefined ? row.updatedAt : row.arquivamentoAtualizadoEm;
    if (instante === null) return;

    await this.database.run(
      `UPDATE treinos
       SET arquivado = ?, arquivamento_atualizado_em = ?, arquivado_dirty = 0, server_rev = 1,
           dirty = CASE WHEN updated_at > ? THEN dirty ELSE 0 END
       WHERE id = ? AND (arquivamento_atualizado_em IS NULL OR arquivamento_atualizado_em <= ?)`,
      [Number(row.arquivado), instante, row.updatedAt, row.id, instante]
    );
  }
}

function mapRowToPrimitives(row: TreinoRow): TreinoPrimitives {
  return {
    id: row.id,
    name: row.name,
    objetivo: row.objetivo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.arquivado === 1 ? { arquivado: true } : {}),
  };
}
