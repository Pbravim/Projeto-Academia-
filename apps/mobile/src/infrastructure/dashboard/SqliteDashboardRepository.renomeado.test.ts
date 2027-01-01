import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SqliteDashboardRepository } from './SqliteDashboardRepository';

/**
 * Exercício renomeado no catálogo tem sessões com dois nomes gravados. A
 * evolução limita a 10 sessões por exercício: ordenar pelo nome gravado antes da
 * data enchia o limite com as antigas e escondia as novas.
 */

let db: SQLiteDatabaseClient;
let repo: SqliteDashboardRepository;

async function sessao(n: number, nome: string): Promise<string> {
  const data = new Date(Date.UTC(2026, 0, n, 10)).toISOString();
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
  return `st-${n}`;
}

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SqliteDashboardRepository(db);
  const T = '2026-01-01T00:00:00.000Z';
  await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('tr-1', 'Treino A', ?, ?)`, [T, T]);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
     VALUES ('ex-1', 'Nome Novo', 'nome novo', 'Posterior', 'Isolado', 'kg', 0, ?, ?, 0)`, [T, T],
  );
});

describe('evolução de exercício renomeado', () => {
  it('as 10 sessões são as mais recentes, com qualquer nome gravado, e o nome é o atual', async () => {
    for (let n = 1; n <= 10; n += 1) await sessao(n, 'Antigo');
    const novas = [await sessao(11, 'Nome Novo'), await sessao(12, 'Nome Novo')];

    const [evolucao, ...resto] = await repo.getEvolucaoExercicios('tr-1');

    expect(resto).toEqual([]);
    expect(evolucao.exercicioNome).toBe('Nome Novo');
    expect(evolucao.sessoes).toHaveLength(10);
    expect(evolucao.sessoes.slice(0, 2).map((s) => s.sessaoId)).toEqual([...novas].reverse());
  });
});
