import type { MedidaCorporalSyncRow } from '@academia/contracts';

import type { MedidaCorporalRepository } from '../../domain/medidas/medidas';
import { lerValores, MedidaCorporal } from '../../domain/medidas/medidas';
import { nowIso } from '../../shared/utils/syncStamp';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface Linha {
  id: string;
  data_registro: string;
  valores: string;
  observacao: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function ler(texto: string) {
  try {
    return lerValores(JSON.parse(texto));
  } catch {
    return {};
  }
}

export class SQLiteMedidaCorporalRepository implements MedidaCorporalRepository {
  constructor(private readonly database: SQLiteDatabaseClient) {}

  async save(medida: MedidaCorporal): Promise<void> {
    const p = medida.toPrimitives();
    const agora = nowIso();
    await this.database.run(
      `INSERT INTO medidas_corporais (id, data_registro, valores, observacao, created_at, updated_at, deleted_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 1)
       ON CONFLICT(id) DO UPDATE SET
         data_registro = excluded.data_registro, valores = excluded.valores, observacao = excluded.observacao,
         updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
      [p.id, p.dataRegistro, JSON.stringify(p.valores), p.observacao, agora, agora],
    );
  }

  async list(): Promise<MedidaCorporal[]> {
    const linhas = await this.database.getAll<Linha>(
      'SELECT * FROM medidas_corporais WHERE deleted_at IS NULL ORDER BY data_registro DESC, id',
    );
    return linhas.map((l) => MedidaCorporal.restore({ id: l.id, dataRegistro: l.data_registro, valores: ler(l.valores), observacao: l.observacao }));
  }

  async delete(id: string): Promise<void> {
    const agora = nowIso();
    await this.database.run('UPDATE medidas_corporais SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?', [agora, agora, id]);
  }

  async getDirty(): Promise<MedidaCorporalSyncRow[]> {
    const linhas = await this.database.getAll<Linha>('SELECT * FROM medidas_corporais WHERE dirty = 1');
    return linhas
      .map((l) => ({
        id: l.id, dataRegistro: l.data_registro, valores: ler(l.valores) as Record<string, number>, observacao: l.observacao,
        createdAt: l.created_at, updatedAt: l.updated_at, deletedAt: l.deleted_at,
      }))
      // A API recusa medição viva sem valores, e uma recusa derrubaria o backup inteiro. Exclusão sobe sempre.
      .filter((l) => l.deletedAt != null || Object.keys(l.valores).length > 0);
  }

  async applyServerRows(rows: MedidaCorporalSyncRow[]): Promise<void> {
    for (const r of rows) {
      await this.database.run(
        // Guarda LWW: linha local pendente e mais nova nunca é sobrescrita pelo eco do servidor.
        `INSERT INTO medidas_corporais (id, data_registro, valores, observacao, created_at, updated_at, deleted_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           data_registro = excluded.data_registro, valores = excluded.valores, observacao = excluded.observacao,
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, dirty = 0
         WHERE medidas_corporais.dirty = 0 OR excluded.updated_at >= medidas_corporais.updated_at`,
        [r.id, r.dataRegistro, JSON.stringify(lerValores(r.valores)), r.observacao, r.createdAt, r.updatedAt, r.deletedAt],
      );
    }
  }

  /** Troca de conta: o que estava pendente não sobe para a conta nova. */
  async descartarPendencias(): Promise<void> {
    await this.database.run('UPDATE medidas_corporais SET dirty = 0 WHERE dirty = 1');
  }
}
