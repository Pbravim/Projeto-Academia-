import { beforeEach, describe, expect, it } from 'vitest';

import type { SQLiteDatabaseClient } from '../../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteSerieRegistradaRepository } from '../../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../../../infrastructure/sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { createTestDatabase } from '../../../test/db-setup';
import { SessaoEncerradaError } from '../errors/SessaoEncerradaError';

import { DeleteSerieUseCase } from './DeleteSerieUseCase';
import { RestaurarSerieUseCase } from './RestaurarSerieUseCase';

/** #167: desfazer a exclusão devolve a série exatamente como era (SQLite real, soft delete). */

const T = '2026-07-01T10:00:00.000Z';

let db: SQLiteDatabaseClient;
let series: SQLiteSerieRegistradaRepository;
let segmentos: SQLiteSerieSegmentoRepository;
let restaurar: RestaurarSerieUseCase;

beforeEach(async () => {
  db = createTestDatabase();
  await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('t1', 'A', ?, ?)`, [T, T]);
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status)
     VALUES ('s1', 't1', 'A', ?, 'em_andamento')`,
    [T],
  );
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot)
     VALUES ('se1', 's1', 'ex1', 0, 'X', 'Peito', 'Composto')`,
  );
  for (const [id, ordem, carga] of [['sr1', 1, 50], ['sr2', 2, 60], ['sr3', 3, 70]] as const) {
    await db.run(
      `INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes, observacao)
       VALUES (?, 'se1', 'valida', ?, ?, 8, 'pegada fechada')`,
      [id, ordem, carga],
    );
  }
  await db.run(
    `INSERT INTO serie_segmentos (id, serie_id, ordem, carga_kg, repeticoes, descanso_segundos, created_at, dirty)
     VALUES ('seg1', 'sr2', 2, 40, 6, 15, ?, 0)`,
    [T],
  );
  series = new SQLiteSerieRegistradaRepository(db);
  segmentos = new SQLiteSerieSegmentoRepository(db);
  restaurar = new RestaurarSerieUseCase({
    serieRegistradaRepository: series,
    serieSegmentoRepository: segmentos,
    sessaoExercicioRepository: new SQLiteSessaoExercicioRepository(db),
    sessaoTreinoRepository: new SQLiteSessaoTreinoRepository(db),
    database: db,
  });
});

async function apagarSr2() {
  const serie = (await series.findById('sr2'))!.toPrimitives();
  const degraus = (await segmentos.listBySerieId('sr2')).map((s) => s.toPrimitives());
  await new DeleteSerieUseCase({ serieRegistradaRepository: series }).execute('sr2');
  return { ...serie, segmentos: degraus };
}

async function listar() {
  return (await series.listBySessaoExercicioId('se1')).map((s) => s.toPrimitives());
}

describe('RestaurarSerieUseCase (#167)', () => {
  it('devolve a série na mesma posição, com os mesmos valores e degraus', async () => {
    const antes = await listar();
    const apagada = await apagarSr2();
    expect(await listar()).toHaveLength(2);

    await restaurar.execute(apagada);

    expect(await listar()).toEqual(antes);
    expect((await segmentos.listBySerieId('sr2')).map((s) => s.toPrimitives())).toEqual(apagada.segmentos);
  });

  it('recusa restaurar em sessão encerrada', async () => {
    const apagada = await apagarSr2();
    await db.run(`UPDATE sessao_treinos SET status = 'finalizada' WHERE id = 's1'`);

    await expect(restaurar.execute(apagada)).rejects.toThrow(SessaoEncerradaError);
    expect(await listar()).toHaveLength(2);
  });
});
