import { beforeEach, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteTreinosDoCicloRepository } from './SQLiteTreinosDoCicloRepository';

/** Exercício renomeado no catálogo: as sessões antigas guardam o nome da época, o relatório mostra o atual. */

const T = '2026-01-01T00:00:00.000Z';
let db: SQLiteDatabaseClient;

beforeEach(async () => {
  db = createTestDatabase();
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
     VALUES ('ex-1', 'Nome Novo', 'nome novo', 'Posterior', 'Isolado', 'kg', 0, ?, ?, 0)`, [T, T],
  );
  for (const [n, nome] of [[1, 'Antigo'], [2, 'Nome Novo']] as const) {
    const data = `2026-01-0${n}T10:00:00.000Z`;
    await db.run(
      `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, data_hora_fim, status, updated_at, dirty)
       VALUES (?, 'tr-1', 'Treino A', ?, ?, 'finalizada', ?, 0)`, [`st-${n}`, data, data, data],
    );
    await db.run(
      `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
       VALUES (?, ?, 'ex-1', 1, ?, 'Posterior', 'Isolado', ?, 0)`, [`se-${n}`, `st-${n}`, nome, data],
    );
    await db.run(
      `INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes, updated_at, dirty)
       VALUES (?, ?, 'valida', 1, 40, 10, ?, 0)`, [`sr-${n}`, `se-${n}`, data],
    );
  }
});

const nomes = async () => (await new SQLiteTreinosDoCicloRepository(db).desde(T)).exercicios.map((e) => [e.exercicioNome, e.sessoes.length]);

it('usa o nome atual do exercício, com todas as sessões juntas', async () => {
  expect(await nomes()).toEqual([['Nome Novo', 2]]);
});

it('exercício excluído: usa o nome gravado na sessão', async () => {
  await db.run(`UPDATE exercises SET name = 'Nome Novo (ex-1)', deleted_at = ? WHERE id = 'ex-1'`, [T]);

  expect(await nomes()).toEqual([['Antigo', 2]]);
});
