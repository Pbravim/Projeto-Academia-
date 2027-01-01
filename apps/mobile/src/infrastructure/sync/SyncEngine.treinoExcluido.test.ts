import type { SyncChanges } from '@academia/contracts';
import { beforeEach, expect, it } from 'vitest';

import { DeleteTreinoUseCase } from '../../application/treinos/use-cases/DeleteTreinoUseCase';
import { createTestDatabase } from '../../test/db-setup';
import { SqliteDashboardRepository } from '../dashboard/SqliteDashboardRepository';
import { SQLiteExerciseAlternativeSyncRepository } from '../exercises/SQLiteExerciseAlternativeSyncRepository';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLitePlanoSemanalRepository } from '../plano/SQLitePlanoSemanalRepository';
import { SQLiteSerieRegistradaRepository } from '../sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { SyncEngine } from './SyncEngine';

/** Treino excluído num aparelho: o outro perde o treino, e o histórico só some se a pessoa pediu. Um banco por aparelho. */

const T = '2026-07-01T10:00:00.000Z';

/** Servidor mínimo: guarda a última versão de cada linha e devolve tudo, também o que foi excluído. */
let guardado: Record<string, Map<string, object>>;
let celular: SQLiteDatabaseClient;
let tablet: SQLiteDatabaseClient;

async function sincronizar(db: SQLiteDatabaseClient): Promise<SyncChanges> {
  let enviado!: SyncChanges;
  const vazio = { getDirty: async () => [], applyServerRows: async () => undefined };
  await new SyncEngine(
    { sync: async ({ changes }) => {
      enviado = changes;
      for (const [tabela, linhas] of Object.entries(changes)) {
        if (!Array.isArray(linhas)) continue;
        guardado[tabela] ??= new Map();
        for (const linha of linhas as { id?: string }[]) guardado[tabela].set(linha.id ?? JSON.stringify(linha), linha);
      }
      const tudo = Object.fromEntries(Object.entries(guardado).map(([tabela, linhas]) => [tabela, [...linhas.values()]]));
      return { newCursor: 'c', serverChanges: { ...changes, ...tudo } as SyncChanges };
    } },
    { getItem: async () => null, setItem: async () => undefined },
    new SQLiteExerciseRepository(db), new SQLiteTreinoRepository(db), new SQLiteTreinoExercicioRepository(db),
    new SQLiteSessaoTreinoRepository(db), new SQLiteSessaoExercicioRepository(db), new SQLiteSerieRegistradaRepository(db),
    new SQLiteSerieSegmentoRepository(db), vazio, new SQLiteExerciseAlternativeSyncRepository(db), db, { attempts: 1, baseDelayMs: 0 },
  ).run();
  return enviado;
}

const excluirTreino = (db: SQLiteDatabaseClient, ...args: Parameters<DeleteTreinoUseCase['execute']>) => new DeleteTreinoUseCase({
  treinoRepository: new SQLiteTreinoRepository(db), treinoExercicioRepository: new SQLiteTreinoExercicioRepository(db),
  sessaoTreinoRepository: new SQLiteSessaoTreinoRepository(db), sessaoExercicioRepository: new SQLiteSessaoExercicioRepository(db),
  serieRegistradaRepository: new SQLiteSerieRegistradaRepository(db), planoSemanalRepository: new SQLitePlanoSemanalRepository(db), database: db,
}).execute(...args);

async function criarSessao(db: SQLiteDatabaseClient, id: string, status: string) {
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty)
     VALUES (?, 'tr', 'Treino A', ?, ?, ?, 1)`, [id, T, status, T]);
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES (?, ?, 'ex-1', 1, 'Supino', 'Peito', 'Composto', ?, 1)`, [id, id, T]);
  await db.run(
    `INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, carga_kg, repeticoes, updated_at, dirty)
     VALUES (?, ?, 1, 80, 8, ?, 1)`, [id, id, T]);
}

async function oQueMostra(db: SQLiteDatabaseClient) {
  const painel = new SqliteDashboardRepository(db);
  const { evolucaoPorTreino } = await painel.getStats();
  return {
    treino: (await new SQLiteTreinoRepository(db).findById('tr')) !== null,
    emAndamento: await new SQLiteSessaoTreinoRepository(db).temEmAndamentoDoTreino('tr'),
    historico: evolucaoPorTreino.map((g) => [g.treinoNome, g.sessoes.map((s) => s.id)]),
    series: (await painel.getEvolucaoExercicios()).flatMap((e) => e.sessoes.flatMap((s) => s.series)),
  };
}
const SERIE = { cargaKg: 80, repeticoes: 8 };
const SO_O_HISTORICO = { treino: false, emAndamento: false, historico: [['Treino A', ['feita']]], series: [SERIE] };

beforeEach(async () => {
  guardado = {};
  [celular, tablet] = [createTestDatabase(), createTestDatabase()];
  await celular.run(`INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES ('tr', 'Treino A', ?, ?, 1)`, [T, T]);
  await criarSessao(celular, 'feita', 'finalizada');
  await criarSessao(celular, 'aberta', 'em_andamento');
  await sincronizar(celular);
  await sincronizar(tablet);
  expect(await oQueMostra(tablet)).toEqual({ ...SO_O_HISTORICO, treino: true, emAndamento: true });
});

it('mantendo o histórico, o outro aparelho perde o treino e a sessão aberta, mas não as sessões feitas', async () => {
  await excluirTreino(celular, 'tr');
  const enviado = await sincronizar(celular);
  expect(enviado.sessaoTreinos.map((s) => [s.id, s.deletedAt !== null])).toEqual([['aberta', true]]);
  await sincronizar(tablet);

  for (const aparelho of [celular, tablet]) expect(await oQueMostra(aparelho)).toEqual(SO_O_HISTORICO);
});

it('um aparelho novo, que só conhece o treino já excluído, também recebe o histórico', async () => {
  await excluirTreino(celular, 'tr');
  await sincronizar(celular);
  const novo = createTestDatabase();
  await sincronizar(novo);

  expect(await oQueMostra(novo)).toEqual(SO_O_HISTORICO);
});

it('pedindo para apagar o histórico, ele some dos dois', async () => {
  await excluirTreino(celular, 'tr', { apagarHistorico: true });
  await sincronizar(celular);
  await sincronizar(tablet);

  for (const aparelho of [celular, tablet]) {
    expect(await oQueMostra(aparelho)).toEqual({ treino: false, emAndamento: false, historico: [], series: [] });
  }
});
