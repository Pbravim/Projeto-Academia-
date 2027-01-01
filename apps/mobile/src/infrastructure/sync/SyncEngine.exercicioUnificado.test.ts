import type { ExerciseSyncRow, SessaoExercicioSyncRow, SyncChanges, TreinoExercicioSyncRow } from '@academia/contracts';
import { beforeEach, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import { SQLiteExerciseAlternativeSyncRepository } from '../exercises/SQLiteExerciseAlternativeSyncRepository';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteSessaoExercicioRepository } from '../sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { SyncEngine } from './SyncEngine';

/**
 * O servidor não troca o exercício de um item já gravado: as linhas antigas citam o seed-ex-007
 * para sempre, e aparelhos com app antigo criam outras. Aqui elas entram já como seed-ex-045.
 */

const T = '2026-12-31T10:00:00.000Z';
const DEPOIS = '2099-01-01T00:00:00.000Z';
const linha = (id: string, exercicioId: string, extra: Partial<TreinoExercicioSyncRow> = {}): TreinoExercicioSyncRow => ({
  id, treinoId: 'tr', exercicioId, ordem: 1, seriesRecomendadas: 3, execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: null,
  metodo: 'normal', grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  updatedAt: T, deletedAt: null, ...extra,
});
const sessao = (id: string, exercicioId: string, por: string | null): SessaoExercicioSyncRow => ({
  id, sessaoTreinoId: 'st', exercicioId, ordem: 1, nomeSnapshot: 'Flexao de Braco', grupoMuscularSnapshot: 'Peito', categoriaSnapshot: 'Composto',
  equipamentoSnapshot: null, musculoAlvoSnapshot: null, nomeOriginalSnapshot: null, movementPatternSnapshot: null, realizado: true,
  seriesRecomendadas: null, execucoesRecomendadas: null, cargaPadrao: null, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
  trackingTypeSnapshot: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: por, substituicaoMotivo: null, createdAt: T, updatedAt: T, deletedAt: null,
});

let db: SQLiteDatabaseClient;
let enviados: TreinoExercicioSyncRow[];

async function receber(mudancas: Partial<SyncChanges>): Promise<void> {
  const vazio = () => ({ getDirty: async () => [], applyServerRows: async () => undefined });
  await new SyncEngine(
    { sync: async ({ changes }) => {
      enviados = changes.treinoExercicios;
      return { newCursor: 'c', serverChanges: {
        exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [], seriesRegistradas: [],
        serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [], ...mudancas,
      } };
    } },
    { getItem: async () => null, setItem: async () => undefined },
    new SQLiteExerciseRepository(db), new SQLiteTreinoRepository(db), new SQLiteTreinoExercicioRepository(db),
    new SQLiteSessaoTreinoRepository(db), new SQLiteSessaoExercicioRepository(db), vazio(), vazio(), vazio(),
    new SQLiteExerciseAlternativeSyncRepository(db), db, { attempts: 1, baseDelayMs: 0 },
  ).run();
}
const itens = () => db.getAll<{ id: string; exercicio_id: string; excluido: number; dirty: number }>(
  `SELECT id, exercicio_id, deleted_at IS NOT NULL AS excluido, dirty FROM treino_exercicios ORDER BY id`);
const vivo = (id: string) => ({ id, exercicio_id: 'seed-ex-045', excluido: 0, dirty: 0 });
const repetido = (id: string, dirty: number) => ({ id, exercicio_id: 'seed-ex-007', excluido: 1, dirty });

beforeEach(async () => {
  db = createTestDatabase();
  await receber({
    treinos: [{ id: 'tr', name: 'Peito', objetivo: null, createdAt: T, updatedAt: T, deletedAt: null }],
    sessaoTreinos: [{ id: 'st', treinoId: 'tr', treinoNomeSnapshot: 'Peito', dataHoraInicio: T, dataHoraFim: T, status: 'finalizada', arquivado: false, createdAt: T, updatedAt: T, deletedAt: null }],
  });
});

it('treino, histórico e substituição que citam o 007 entram com o 045, e nada fica por enviar', async () => {
  for (let vez = 0; vez < 2; vez += 1) {
    await receber({ treinoExercicios: [linha('te', 'seed-ex-007')], sessaoExercicios: [sessao('se-1', 'seed-ex-007', null), sessao('se-2', 'seed-ex-001', 'seed-ex-007')] });
    expect(await itens()).toEqual([vivo('te')]);
    expect(await db.getAll('SELECT exercicio_id AS e, substituido_por_exercicio_id AS por, dirty FROM sessao_exercicios ORDER BY id'))
      .toEqual([{ e: 'seed-ex-045', por: null, dirty: 0 }, { e: 'seed-ex-001', por: 'seed-ex-045', dirty: 0 }]);
  }
});

it('o exercício 007 em si nunca volta pelo servidor', async () => {
  const exercicio: ExerciseSyncRow = {
    id: 'seed-ex-007', name: 'Flexao de Braco', normalizedName: 'flexao de braco', groupMuscle: 'Peito', category: 'Composto', equipment: null,
    loadUnit: 'kg', isCustom: false, mediaOnline: null, mediaLocal: null, musculoAlvo: null, movementPattern: null, stabilizers: null, executionType: null,
    nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 99, trackingType: null, createdAt: T, updatedAt: DEPOIS, deletedAt: null,
  };
  await receber({ exercises: [exercicio] });
  expect(await new SQLiteExerciseRepository(db).findById('seed-ex-007')).toBeNull();
  expect((await new SQLiteExerciseRepository(db).findById('seed-ex-045'))?.toPrimitives().name).toBe('Flexao de Braco');
});

it.each([
  ['007 primeiro', ['a', 'b'], ['seed-ex-007', 'seed-ex-045']],
  ['045 primeiro', ['b', 'a'], ['seed-ex-045', 'seed-ex-007']],
])('treino do servidor com os dois (%s): o mesmo item vence em qualquer ordem, e o outro sobe como excluído uma vez', async (_n, ids, exercicios) => {
  await receber({ treinoExercicios: ids.map((id, i) => linha(id, exercicios[i])) });
  expect(await itens()).toEqual([vivo('a'), repetido('b', 1)]);

  await receber({ treinoExercicios: [linha('b', exercicios[ids.indexOf('b')], { deletedAt: DEPOIS, updatedAt: DEPOIS })] });
  expect(enviados.map((e) => [e.id, e.deletedAt !== null])).toEqual([['b', true]]);
  expect(enviados[0]).toMatchObject({ seriesRecomendadas: 3, execucoesRecomendadas: 10 });
  expect(await itens()).toEqual([vivo('a'), repetido('b', 0)]);

  await receber({});
  expect(enviados).toEqual([]);
});

it.each([['antes', 0], ['depois', 1]])('item excluído que chega %s não derruba o que está em uso', async (_n, posicao) => {
  const linhas = [linha('b', 'seed-ex-045')];
  linhas.splice(posicao, 0, linha('a', 'seed-ex-007', { deletedAt: T }));
  await receber({ treinoExercicios: linhas });
  expect((await itens()).filter((i) => !i.excluido)).toEqual([vivo('b')]);
});

it('alternativas que citam o 007 entram no 045; entre a antiga e a atual vale a mais recente, em qualquer ordem', async () => {
  const par = (a: string, b: string, quando: string, fim: string | null = null) => ({ exercicioId: a, alternativaId: b, updatedAt: quando, deletedAt: fim });
  const pares = [par('seed-ex-007', 'seed-ex-001', T), par('seed-ex-045', 'seed-ex-001', DEPOIS, DEPOIS), par('seed-ex-007', 'seed-ex-045', T), par('seed-ex-002', 'seed-ex-007', T)];
  for (const lista of [pares, [...pares].reverse()]) {
    await receber({ exerciseAlternatives: lista });
    expect(await db.getAll('SELECT exercicio_id AS a, alternativa_id AS b, deleted_at AS fim FROM exercise_alternatives ORDER BY 1')).toEqual([
      { a: 'seed-ex-002', b: 'seed-ex-045', fim: null }, { a: 'seed-ex-045', b: 'seed-ex-001', fim: DEPOIS },
    ]);
  }
});
