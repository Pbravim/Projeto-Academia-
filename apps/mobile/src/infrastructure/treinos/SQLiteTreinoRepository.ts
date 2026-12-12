import type { TreinoSyncRow } from '@academia/contracts';

import { Treino, type TreinoPrimitives } from '../../domain/treinos/entities/Treino';
import type { TreinoRepository } from '../../domain/treinos/repositories/TreinoRepository';
import { generateId } from '../../shared/utils/generateId';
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

  async setArquivado(id: string, arquivado: boolean): Promise<boolean> {
    const value = Number(arquivado);
    const changes = await this.database.runWithChanges(
      `UPDATE treinos SET arquivado = ?, dirty = 1, arquivado_dirty = 1,
         arquivamento_origem = COALESCE(arquivamento_origem, ?),
         arquivamento_numero = arquivamento_numero + 1
       WHERE id = ? AND deleted_at IS NULL AND arquivado <> ?`,
      [value, generateId(), id, value]
    );
    return changes > 0 || (await this.findById(id)) !== null;
  }

  async reidentificarArquivamentoImportado(): Promise<void> {
    // A cópia pode ser usada em outro aparelho. Preserve ações pendentes com uma nova origem.
    await this.database.run(
      `UPDATE treinos
       SET arquivamento_origem = CASE WHEN arquivado_dirty = 1 THEN lower(hex(randomblob(16))) ELSE NULL END,
           arquivamento_numero = arquivado_dirty
       WHERE arquivamento_origem IS NOT NULL`
    );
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
      arquivamento_versao: number;
      arquivamento_origem: string | null;
      arquivamento_numero: number;
    }>(
      `SELECT id, name, objetivo, created_at, updated_at, arquivado, arquivado_dirty,
              arquivamento_versao, arquivamento_origem, arquivamento_numero, deleted_at
       FROM treinos WHERE dirty = 1`
    );
    // Só envia o estado quando houve uma ação de arquivar ou restaurar neste aparelho.
    return rows.map((r) => ({
      id: r.id, name: r.name, objetivo: r.objetivo,
      createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at,
      ...(r.arquivado_dirty === 1 ? {
        arquivado: r.arquivado === 1,
        arquivamentoVersao: r.arquivamento_versao,
        arquivamentoOrigem: r.arquivamento_origem ?? undefined,
        arquivamentoNumero: r.arquivamento_numero,
      } : {}),
    }));
  }

  async applyServerRows(rows: TreinoSyncRow[], enviados: TreinoSyncRow[] = []): Promise<void> {
    const enviadosPorId = new Map(enviados.map((row) => [row.id, row]));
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
      await this.applyArquivamento(r, enviadosPorId.get(r.id));
    }
  }

  private async applyArquivamento(row: TreinoSyncRow, enviado?: TreinoSyncRow): Promise<void> {
    if (typeof row.arquivado !== 'boolean' || row.arquivamentoVersao === undefined) return;
    const tentativa = [enviado?.arquivamentoOrigem ?? null, enviado?.arquivamentoNumero ?? null] as const;
    // Um recibo só baixa a alteração pendente se ela ainda for a do push.
    const podeAplicar = 'arquivado_dirty = 0 OR (arquivamento_origem = ? AND arquivamento_numero = ?)';

    await this.database.run(
      `UPDATE treinos
       SET arquivado = CASE WHEN ${podeAplicar} THEN ? ELSE arquivado END,
           arquivado_dirty = CASE WHEN ${podeAplicar} THEN 0 ELSE arquivado_dirty END,
           dirty = CASE WHEN updated_at > ? THEN dirty WHEN ${podeAplicar} THEN 0 ELSE dirty END,
           arquivamento_versao = ?, server_rev = 1
       WHERE id = ? AND arquivamento_versao <= ?`,
      [
        ...tentativa, Number(row.arquivado),
        ...tentativa,
        row.updatedAt, ...tentativa,
        row.arquivamentoVersao, row.id, row.arquivamentoVersao,
      ]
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
