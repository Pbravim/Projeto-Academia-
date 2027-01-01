import type { ExerciseSyncRow, SyncResponse, TreinoExercicioSyncRow } from '@academia/contracts';
import { beforeEach, expect, it, vi } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import { ExerciseSeedLoader } from '../exercises/ExerciseSeedLoader';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { SyncEngine } from './SyncEngine';

/**
 * Treino montado noutro aparelho com um exercício que este ainda não conhece. A
 * FK desfazia o pull inteiro e, sem avançar o cursor, todo sync seguinte falhava igual.
 */

const T = '2026-12-31T10:00:00.000Z';
const AUSENTE = 'seed-ex-999';
const item: TreinoExercicioSyncRow = {
  id: 'te-1', treinoId: 'tr-1', exercicioId: AUSENTE, ordem: 1, seriesRecomendadas: 3, execucoesRecomendadas: 10,
  cargaPadrao: null, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null, duracaoRecomendadaSegundos: null,
  distanciaRecomendadaMetros: null, intensidadeRecomendada: null, updatedAt: T, deletedAt: null,
};
const exercicio: ExerciseSyncRow = {
  id: AUSENTE, name: 'Exercicio Futuro', normalizedName: 'exercicio futuro', groupMuscle: 'Peito', category: 'Composto',
  equipment: null, loadUnit: 'kg', isCustom: false, mediaOnline: null, mediaLocal: null, musculoAlvo: null,
  movementPattern: null, stabilizers: null, executionType: null, nameVariations: null, primaryEquipment: null,
  secondaryEquipment: null, catalogVersion: 1, trackingType: null, createdAt: T, updatedAt: '2024-01-01T00:00:00.000Z', deletedAt: null,
};
const resposta = (mudancas: Partial<SyncResponse['serverChanges']>): SyncResponse => ({
  newCursor: 'c1',
  serverChanges: {
    exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
    seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [], ...mudancas,
  },
});

let db: SQLiteDatabaseClient;
let exercicios: SQLiteExerciseRepository;
const setItem = vi.fn(async () => undefined);
const nomeNaLista = async () => (await exercicios.list()).map((e) => e.toPrimitives()).find((e) => e.id === AUSENTE)?.name;

async function receber(mudancas: Partial<SyncResponse['serverChanges']>) {
  const vazio = () => ({ getDirty: async () => [], applyServerRows: async () => undefined });
  await new SyncEngine(
    { sync: async () => resposta(mudancas) }, { getItem: async () => null, setItem },
    exercicios, new SQLiteTreinoRepository(db), new SQLiteTreinoExercicioRepository(db),
    vazio(), vazio(), vazio(), vazio(), vazio(), vazio(), db, { attempts: 1, baseDelayMs: 0 },
  ).run();
}

beforeEach(async () => {
  setItem.mockClear();
  db = createTestDatabase();
  exercicios = new SQLiteExerciseRepository(db);
  await exercicios.list(); // catálogo já em memória, como com o app aberto
  await receber({
    treinos: [{ id: 'tr-1', name: 'Peito', objetivo: null, createdAt: T, updatedAt: T, deletedAt: null }],
    treinoExercicios: [item],
  });
});

it('o treino entra, o cursor avança e o exercício aparece como provisório', async () => {
  expect(await db.getFirst(`SELECT exercicio_id FROM treino_exercicios WHERE id = 'te-1'`)).toEqual({ exercicio_id: AUSENTE });
  expect(setItem).toHaveBeenCalledWith(expect.any(String), 'c1');
  expect(await nomeNaLista()).toBe(`Exercício indisponível (${AUSENTE})`);
  expect(await exercicios.getDirty()).toEqual([]);
});

it('o provisório vira o exercício de verdade quando o servidor o envia', async () => {
  await receber({ exercises: [exercicio] });

  expect(await nomeNaLista()).toBe('Exercicio Futuro');
});

it('um personalizado que chega depois continua personalizado', async () => {
  await receber({ exercises: [{ ...exercicio, isCustom: true, catalogVersion: 0 }] });

  expect((await exercicios.findById(AUSENTE))?.toPrimitives()).toMatchObject({ name: 'Exercicio Futuro', isCustom: true });
});

it('o provisório vira o exercício de verdade quando o app atualizado carrega o catálogo', async () => {
  await new ExerciseSeedLoader(exercicios).loadSeedFile({
    catalog_version: 1,
    exercises: [{
      id: AUSENTE, name: 'Exercicio Futuro', name_variations: [], group_muscles: ['Peito'], category: 'Composto', equipment: null,
      primary_equipment: null, secondary_equipment: null, movement_pattern: null, musculo_alvo: [], stabilizers: [],
      execution_type: null, equivalent_alternatives: [], muscle_group_alternatives: [],
    }],
  });

  expect(await nomeNaLista()).toBe('Exercicio Futuro');
});
