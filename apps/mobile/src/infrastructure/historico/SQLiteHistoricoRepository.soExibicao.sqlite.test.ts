import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import { buildHistoricoExercicioViewModel } from '../../ui/historico/presenters/buildHistoricoExercicioViewModel';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteHistoricoRepository } from './SQLiteHistoricoRepository';

/** #292: o que fica fora da lista de séries "só para exibir", contra o SQLite real. */

const EXERCICIO = 'seed-ex-284';
let db: SQLiteDatabaseClient;

async function criarSessao(tipo: string) {
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at)
     VALUES (?, 'X', 'x', 'Reabilitacao', 'Rehabilitation', 'kg', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`, [EXERCICIO]);
  await db.run(`INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, data_hora_fim, status)
    VALUES ('s1', NULL, 'Livre', '2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z', 'finalizada')`);
  await db.run(`INSERT INTO sessao_exercicios
    (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, tracking_type_snapshot)
    VALUES ('se1', 's1', ?, 1, 'X', 'Reabilitacao', 'Rehabilitation', ?)`, [EXERCICIO, tipo]);
}
const criarSerie = (id: string, ordem: number, tipoSerie: string, repeticoes: number | null, duracao: number | null, cargaKg: number | null = null) =>
  db.run(`INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes, duracao_segundos)
    VALUES (?, 'se1', ?, ?, ?, ?, ?)`, [id, tipoSerie, ordem, cargaKg, repeticoes, duracao]);

beforeEach(() => { db = createTestDatabase(); });

describe('séries só para exibir no histórico', () => {
  it('cardio não entra; a mesma série por tempo em sustentação entra', async () => {
    await criarSessao('cardio');
    await criarSerie('a', 1, 'valida', null, 600);
    const repositorio = new SQLiteHistoricoRepository(db);

    const [cardio] = await repositorio.getHistoricoExercicio(EXERCICIO);
    expect(cardio.series).toEqual([]);
    expect(cardio.seriesSoExibicao).toBeUndefined();

    await db.run("UPDATE sessao_exercicios SET tracking_type_snapshot = 'hold'");
    const [hold] = await repositorio.getHistoricoExercicio(EXERCICIO);
    expect(hold.seriesSoExibicao).toHaveLength(1);
  });

  it('aquecimento sem carga aparece apagado e fora da contagem de séries', async () => {
    await criarSessao('reps_only');
    await criarSerie('w', 1, 'aquecimento', 20, null);
    await criarSerie('a', 2, 'valida', 12, null);
    await criarSerie('b', 3, 'valida', 12, null, 2);

    const execucoes = await new SQLiteHistoricoRepository(db).getHistoricoExercicio(EXERCICIO);
    const [linha] = buildHistoricoExercicioViewModel('X', execucoes, 'pt-BR').sessionRows;

    expect(execucoes[0].seriesSoExibicao?.map((s) => [s.id, s.tipoSerie])).toEqual([['w', 'aquecimento'], ['a', 'valida']]);
    expect(linha.sets.map((s) => s.muted)).toEqual([true, false, false]);
    expect(linha.setsCountLabel).toContain('2');
    expect(linha.volumeLabel).toBe('24 kg');
  });
});
