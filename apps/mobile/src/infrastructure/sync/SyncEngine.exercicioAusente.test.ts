import type { ExerciseSyncRow, SyncResponse, TreinoExercicioSyncRow } from '@academia/contracts';
import { beforeEach, expect, it, vi } from 'vitest';

import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { exercicioLocalDoPrescrito } from '../../application/prescricoes/IniciarSessaoPrescritaUseCase';
import { createTestDatabase } from '../../test/db-setup';
import { SqliteDashboardRepository } from '../dashboard/SqliteDashboardRepository';
import { ExerciseSeedLoader } from '../exercises/ExerciseSeedLoader';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteTreinosDoCicloRepository } from '../plano/SQLiteTreinosDoCicloRepository';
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

it.each([
  ['recebeu mídia', () => exercicios.updateMedia(AUSENTE, null, 'file://minha.gif'), 'file://minha.gif'],
  ['foi editado', async () => {
    await new UpdateExerciseUseCase({ exerciseRepository: exercicios, now: () => new Date('2027-01-01') })
      .execute({ id: AUSENTE, name: 'Apelido', groupMuscles: ['Peito'], category: 'Composto', mediaLocal: 'file://minha.gif' });
  }, 'file://minha.gif'],
  ['foi excluído', () => exercicios.delete(AUSENTE), null],
])('o provisório que %s também dá lugar ao do servidor e ao do catálogo', async (_nome, mexer, midia) => {
  for (const [nome, preencher] of [['Exercicio Futuro', () => receber({ exercises: [exercicio] })], ['Do Seed', carregarSeed]] as const) {
    await db.run('DELETE FROM treino_exercicios');
    await db.run('DELETE FROM exercises WHERE id = ?', [AUSENTE]);
    await receber({ treinoExercicios: [item] });
    await mexer();

    await preencher();

    expect((await exercicios.findById(AUSENTE))?.toPrimitives()).toMatchObject({ name: nome, mediaLocal: midia, catalogVersion: 1 });
  }
});

it('exercício de verdade editado pelo usuário continua recusando a linha mais antiga do servidor', async () => {
  await receber({ exercises: [exercicio] });
  await exercicios.updateMedia(AUSENTE, null, 'file://minha.gif');

  await receber({ exercises: [{ ...exercicio, name: 'Outro', normalizedName: 'outro' }] });

  expect(await nomeNaLista()).toBe('Exercicio Futuro');
});

it('um personalizado que chega depois continua personalizado', async () => {
  await receber({ exercises: [{ ...exercicio, isCustom: true, catalogVersion: 0 }] });

  expect((await exercicios.findById(AUSENTE))?.toPrimitives()).toMatchObject({ name: 'Exercicio Futuro', isCustom: true });
});

async function carregarSeed() {
  await new ExerciseSeedLoader(exercicios).loadSeedFile({
    catalog_version: 1,
    exercises: [{
      id: AUSENTE, name: 'Do Seed', name_variations: [], group_muscles: ['Peito'], category: 'Composto', equipment: null,
      primary_equipment: null, secondary_equipment: null, movement_pattern: null, musculo_alvo: [], stabilizers: [],
      execution_type: null, equivalent_alternatives: [], muscle_group_alternatives: [],
    }],
  });
}

it('o provisório vira o exercício de verdade quando o app atualizado carrega o catálogo', async () => {
  await carregarSeed();

  expect(await nomeNaLista()).toBe('Do Seed');
});

it('relatório do ciclo, evolução e recordes usam o nome gravado na sessão, não o do provisório', async () => {
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, data_hora_fim, status, updated_at, dirty)
     VALUES ('st-1', 'tr-1', 'Peito', ?, ?, 'finalizada', ?, 0)`, [T, T, T],
  );
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES ('se-1', 'st-1', ?, 1, 'Nome da Sessao', 'Peito', 'Composto', ?, 0)`, [AUSENTE, T],
  );
  await db.run(
    `INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes, updated_at, dirty)
     VALUES ('sr-1', 'se-1', 'valida', 1, 40, 10, ?, 0)`, [T],
  );
  const painel = new SqliteDashboardRepository(db);

  expect((await new SQLiteTreinosDoCicloRepository(db).desde(T)).exercicios[0].exercicioNome).toBe('Nome da Sessao');
  expect((await painel.getEvolucaoExercicios('tr-1'))[0].exercicioNome).toBe('Nome da Sessao');
  expect((await painel.getStats()).recordesPessoais[0].exercicioNome).toBe('Nome da Sessao');
});

it('ficha do personal com exercício provisório o trata como ausente: cria o do aluno, com o nome do personal', async () => {
  const daFicha = { id: AUSENTE, nome: 'Esteira Nova', tipo: 'cardio' as const };

  expect(await exercicioLocalDoPrescrito(exercicios, 'aluno', daFicha)).toBeNull();
  await carregarSeed();
  expect((await exercicioLocalDoPrescrito(exercicios, 'aluno', daFicha))?.toPrimitives().id).toBe(AUSENTE);
});
