import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeEach, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * #297: dois aparelhos criam "Remada Z" cada um por si, e um exclui a sua. O exercício em uso no outro não pode
 * mudar de nome por causa de uma linha que ninguém vê. O servidor repete `apps/api/src/sync/lww.ts`.
 */

const CRIADO = '2026-12-01T10:00:00.000Z';
const EXCLUIDO = '2026-12-02T10:00:00.000Z';
const relogio = (r: ExerciseSyncRow) => ((r.updatedAt ?? '') >= (r.deletedAt ?? '') ? r.updatedAt : r.deletedAt ?? '');

let servidor: Map<string, ExerciseSyncRow>;

class Aparelho {
  readonly db: SQLiteDatabaseClient = createTestDatabase();
  readonly repo = new SQLiteExerciseRepository(this.db);

  async sincronizar(): Promise<number> {
    const enviadas = await this.repo.getDirty();
    for (const e of enviadas) {
      const guardada = servidor.get(e.id);
      if (!guardada || relogio(e) >= relogio(guardada)) servidor.set(e.id, e);
    }
    await this.db.withTransaction(() => this.repo.applyServerRows([...servidor.values()]));
    return enviadas.length;
  }

  criar(id: string) {
    return this.db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
       VALUES (?, 'Remada Z', 'remada z', 'Costas', 'Isolado', 'kg', 1, ?, ?, 1)`, [id, CRIADO, CRIADO]);
  }

  linha(id: string) {
    return this.db.getFirst<{ name: string; updated_at: string; deleted_at: string | null; dirty: number }>(
      'SELECT name, updated_at, deleted_at, dirty FROM exercises WHERE id = ?', [id]);
  }
}

let a: Aparelho;
let b: Aparelho;

beforeEach(async () => {
  servidor = new Map();
  [a, b] = [new Aparelho(), new Aparelho()];
  await a.criar('do-a');
  await b.criar('do-b');
  await b.db.run(`UPDATE exercises SET deleted_at = ?, updated_at = ? WHERE id = 'do-b'`, [EXCLUIDO, EXCLUIDO]);
});

it.each([['já enviado', true], ['ainda por enviar', false]])('o exercício em uso (%s) mantém nome e data; o excluído ganha o sufixo', async (_caso, enviado) => {
  if (enviado) await a.sincronizar();
  await b.sincronizar();
  await a.sincronizar();

  expect(await a.linha('do-a')).toEqual({ name: 'Remada Z', updated_at: CRIADO, deleted_at: null, dirty: 0 });
  expect(await a.linha('do-b')).toEqual({ name: 'Remada Z (do-b)', updated_at: EXCLUIDO, deleted_at: EXCLUIDO, dirty: 0 });
});

it('o nome não sobe mudado para a conta, e os aparelhos param de enviar', async () => {
  for (const aparelho of [a, b, a, b]) await aparelho.sincronizar();

  expect((await a.sincronizar()) + (await b.sincronizar())).toBe(0);
  expect(servidor.get('do-a')).toMatchObject({ name: 'Remada Z', updatedAt: CRIADO, deletedAt: null });
  expect(servidor.get('do-b')).toMatchObject({ name: 'Remada Z', deletedAt: EXCLUIDO });
  for (const aparelho of [a, b]) expect((await aparelho.repo.list()).filter((e) => e.toPrimitives().isCustom).map((e) => e.toPrimitives().name)).toEqual(['Remada Z']);
});

it('"Remada Z (2)" continua livre para a pessoa usar', async () => {
  await b.sincronizar();
  await a.sincronizar();
  expect(await a.db.getFirst(`SELECT id FROM exercises WHERE normalized_name = 'remada z (2)'`)).toBeNull();
});

it('os dois em uso: continua valendo a regra anterior, e nenhum se perde', async () => {
  await b.db.run(`UPDATE exercises SET deleted_at = NULL, updated_at = ? WHERE id = 'do-b'`, [CRIADO]);
  await b.sincronizar();
  await a.sincronizar();
  expect((await a.linha('do-a'))?.name).toBe('Remada Z (do-a)');
  expect((await a.linha('do-b'))?.name).toBe('Remada Z');
});
