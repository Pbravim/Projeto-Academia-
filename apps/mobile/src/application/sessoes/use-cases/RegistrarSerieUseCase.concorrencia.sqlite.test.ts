import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emTransacao } from '../../../bootstrap/emTransacao';
import { SessaoExercicio } from '../../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino } from '../../../domain/sessoes/entities/SessaoTreino';
import { ExpoSQLiteDatabaseClient } from '../../../infrastructure/persistence/sqlite/ExpoSQLiteDatabaseClient';
import { SQLiteSerieRegistradaRepository } from '../../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../../../infrastructure/sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../../../infrastructure/treinos/SQLiteTreinoExercicioRepository';

import { FinalizarSessaoUseCase } from './FinalizarSessaoUseCase';
import { RegistrarSerieUseCase } from './RegistrarSerieUseCase';
import { ToggleExercicioRealizadoUseCase } from './ToggleExercicioRealizadoUseCase';

/** #306: série registrada enquanto o sync aplica a resposta do servidor, na mesma conexão e com o cliente real. */

let db: Database;
const volta = () => new Promise<void>((resolve) => { setImmediate(resolve); });
/** Cada comando vai e volta do banco fora do turno atual, como no aparelho: é aí que as origens se cruzam. */
const noBanco = async <T,>(comando: () => T): Promise<T> => { await volta(); return comando(); };
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: (sql: string) => noBanco(() => { db.exec(sql); }),
    runAsync: (sql: string, params: unknown[] = []) => noBanco(() => ({ changes: db.prepare(sql).run(...params).changes })),
    getFirstAsync: (sql: string, params: unknown[] = []) => noBanco(() => db.prepare(sql).get(...params) ?? null),
    getAllAsync: (sql: string, params: unknown[] = []) => noBanco(() => db.prepare(sql).all(...params)),
    closeAsync: async () => { db.close(); },
  }),
}));

let cliente: ExpoSQLiteDatabaseClient;
let sessoes: SQLiteSessaoTreinoRepository;
let exercicios: SQLiteSessaoExercicioRepository;
let segmentos: SQLiteSerieSegmentoRepository;
let registrar: RegistrarSerieUseCase;

const COMANDOS_DO_SYNC = 12;
/** Ocupa o lugar de `SyncEngine.aplicar`: uma transação com um comando por linha recebida. */
const sync = (falha: boolean) => cliente.withTransaction(async () => {
  for (let i = 0; i < COMANDOS_DO_SYNC; i += 1) await cliente.setSetting(`sync-${i}`, 'x');
  if (falha) throw new Error('sync falhou');
});
const linhas = (id: string) => (db.prepare('SELECT COUNT(*) AS n FROM series_registradas WHERE id = ? AND deleted_at IS NULL').get(id) as { n: number }).n;
const total = () => (db.prepare('SELECT COUNT(*) AS n FROM series_registradas WHERE deleted_at IS NULL').get() as { n: number }).n;

beforeEach(async () => {
  db = new Database(':memory:');
  cliente = new ExpoSQLiteDatabaseClient('teste.db', { info: vi.fn(), error: vi.fn() });
  sessoes = new SQLiteSessaoTreinoRepository(cliente);
  exercicios = new SQLiteSessaoExercicioRepository(cliente);
  segmentos = new SQLiteSerieSegmentoRepository(cliente);
  let n = 0;
  registrar = new RegistrarSerieUseCase({
    sessaoTreinoRepository: sessoes, sessaoExercicioRepository: exercicios, serieSegmentoRepository: segmentos,
    serieRegistradaRepository: new SQLiteSerieRegistradaRepository(cliente),
    treinoExercicioRepository: new SQLiteTreinoExercicioRepository(cliente),
    idGenerator: () => `gerado-${++n}`, database: cliente,
  });
  await sessoes.save(SessaoTreino.create({ id: 's1', treinoId: null, treinoNomeSnapshot: 'Livre', dataHoraInicio: new Date('2027-01-01T10:00:00.000Z') }));
  await cliente.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at)
     VALUES ('supino', 'Supino', 'supino', 'Peito', 'Strength', 'kg', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  );
  await exercicios.save(SessaoExercicio.create({
    id: 'se1', sessaoTreinoId: 's1', exercicioId: 'supino', ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito',
    categoriaSnapshot: 'Strength', equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null,
    realizado: false, seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: null,
    metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null,
    substituicaoMotivo: null, nomeOriginalSnapshot: null,
  }));
});

describe.each([['confirma', false], ['falha', true]])('série registrada enquanto um sync que %s está em curso', (_caso, falha) => {
  /** Começa o sync, espera `inicio` voltas e registra; conta o que a pessoa viu e o que ficou no banco. */
  const sobrepor = async (inicio: number, syncPrimeiro: boolean) => {
    const id = `serie-${falha}-${inicio}-${syncPrimeiro}`;
    const serie = () => registrar.execute({ id, sessaoExercicioId: 'se1', cargaKg: 50 + inicio, repeticoes: 8 }).then(() => true, () => false);
    const esperar = async () => { for (let i = 0; i < inicio; i += 1) await volta(); };
    const doSync = syncPrimeiro ? sync(falha) : esperar().then(() => sync(falha));
    const daSerie = syncPrimeiro ? esperar().then(serie) : serie();
    const [gravou] = await Promise.all([daSerie, doSync.catch(() => undefined)]);
    return { id, gravou, serie };
  };
  const pontos = Array.from({ length: COMANDOS_DO_SYNC * 2 + 6 }, (_, i) => i);

  it.each([['o sync começa antes', true], ['a série começa antes', false]])('%s: em todo ponto, o que foi dito é o que ficou gravado, uma vez só', async (_ordem, syncPrimeiro) => {
    for (const inicio of pontos) {
      const { id, gravou, serie } = await sobrepor(inicio, syncPrimeiro);
      expect([inicio, gravou, linhas(id)]).toEqual([inicio, true, 1]);
      await serie();
      expect([inicio, linhas(id)]).toEqual([inicio, 1]);
    }
    expect(total()).toBe(pontos.length);
  });

  it('marcar o exercício como feito e finalizar a sessão não se perdem com o sync', async () => {
    const marcar = emTransacao(cliente, new ToggleExercicioRealizadoUseCase({ sessaoTreinoRepository: sessoes, sessaoExercicioRepository: exercicios }));
    for (let inicio = 0; inicio < COMANDOS_DO_SYNC; inicio += 1) {
      const doSync = sync(falha).catch(() => undefined);
      for (let i = 0; i < inicio; i += 1) await volta();
      const { realizado } = await marcar.execute('se1');
      await doSync;
      expect([inicio, (await exercicios.findById('se1'))?.toPrimitives().realizado]).toEqual([inicio, realizado]);
    }

    const doSync = sync(falha).catch(() => undefined);
    await volta();
    await new FinalizarSessaoUseCase({ sessaoTreinoRepository: sessoes, now: () => new Date('2027-01-01T11:00:00.000Z'), database: cliente }).execute('s1');
    await doSync;
    expect((await sessoes.findById('s1'))?.isAtiva()).toBe(false);
  });
});

describe('repetir o registro com o mesmo id', () => {
  const pedido = { id: 'x', sessaoExercicioId: 'se1', cargaKg: 40, repeticoes: 8, segmentos: [{ cargaKg: 30, repeticoes: 6 }] };

  it('grava a mesma série, no mesmo lugar e sem repetir os degraus, com os valores do último pedido', async () => {
    await registrar.execute(pedido);
    await registrar.execute({ sessaoExercicioId: 'se1', cargaKg: 41, repeticoes: 8 });
    const repetida = await registrar.execute({ ...pedido, cargaKg: 42 });

    expect(repetida).toMatchObject({ id: 'x', ordem: 1, cargaKg: 42 });
    expect(total()).toBe(2);
    expect((await segmentos.listBySerieId('x')).map((s) => s.toPrimitives().cargaKg)).toEqual([30]);
  });
});
