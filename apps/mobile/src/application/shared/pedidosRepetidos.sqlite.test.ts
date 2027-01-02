import type { PrescricaoRecebida } from '@academia/contracts';
import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SessaoExercicio } from '../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino } from '../../domain/sessoes/entities/SessaoTreino';
import { Treino } from '../../domain/treinos/entities/Treino';
import { SQLiteExerciseRepository } from '../../infrastructure/exercises/SQLiteExerciseRepository';
import { ExpoSQLiteDatabaseClient } from '../../infrastructure/persistence/sqlite/ExpoSQLiteDatabaseClient';
import { SQLiteSerieRegistradaRepository } from '../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSessaoExercicioRepository } from '../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../../infrastructure/treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../../infrastructure/treinos/SQLiteTreinoRepository';
import { IniciarSessaoPrescritaUseCase } from '../prescricoes/IniciarSessaoPrescritaUseCase';
import { AddExercicioASessaoUseCase } from '../sessoes/use-cases/AddExercicioASessaoUseCase';
import { FinalizarSessaoUseCase } from '../sessoes/use-cases/FinalizarSessaoUseCase';
import { IniciarSessaoLivreUseCase } from '../sessoes/use-cases/IniciarSessaoLivreUseCase';
import { IniciarSessaoUseCase } from '../sessoes/use-cases/IniciarSessaoUseCase';
import { SalvarSessaoComoTreinoUseCase } from '../sessoes/use-cases/SalvarSessaoComoTreinoUseCase';
import { SubstituirExercicioSessaoUseCase } from '../sessoes/use-cases/SubstituirExercicioSessaoUseCase';
import { ExercicioJaNoTreinoError } from '../treinos/errors/ExercicioJaNoTreinoError';
import { AddExercicioAoTreinoUseCase } from '../treinos/use-cases/AddExercicioAoTreinoUseCase';

/** #306: dois toques enquanto o sync ocupa o banco. Os dois pedidos esperam a vez; só um pode valer. */

let db: Database;
const volta = () => new Promise<void>((resolve) => { setImmediate(resolve); });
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

const AGORA = new Date('2027-01-01T10:00:00.000Z');
let cliente: ExpoSQLiteDatabaseClient;
let deps: ReturnType<typeof montar>;

const montar = () => {
  let n = 0;
  return {
    sessaoTreinoRepository: new SQLiteSessaoTreinoRepository(cliente),
    sessaoExercicioRepository: new SQLiteSessaoExercicioRepository(cliente),
    serieRegistradaRepository: new SQLiteSerieRegistradaRepository(cliente),
    treinoRepository: new SQLiteTreinoRepository(cliente),
    treinoExercicioRepository: new SQLiteTreinoExercicioRepository(cliente),
    exerciseRepository: new SQLiteExerciseRepository(cliente),
    idGenerator: () => `id-${++n}`, now: () => AGORA, database: cliente,
  };
};
const contar = (de: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${de}`).get() as { n: number }).n;
const ativas = () => contar("sessao_treinos WHERE status = 'em_andamento' AND deleted_at IS NULL");

/** Os pedidos chegam com o sync no meio; devolve quantos deram certo. */
const duranteOSync = async (...pedidos: (() => Promise<unknown>)[]) => {
  const doSync = cliente.withTransaction(async () => { for (let i = 0; i < 20; i += 1) await cliente.setSetting(`sync-${i}`, 'x'); });
  await volta();
  const resultados = await Promise.allSettled(pedidos.map((pedir) => pedir()));
  await doSync;
  return resultados.filter((r) => r.status === 'fulfilled').length;
};
const duasVezes = (pedir: () => Promise<unknown>) => duranteOSync(pedir, pedir);

beforeEach(async () => {
  db = new Database(':memory:');
  cliente = new ExpoSQLiteDatabaseClient('teste.db', { info: vi.fn(), error: vi.fn() });
  deps = montar();
  for (const id of ['supino', 'remada']) {
    await cliente.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at)
       VALUES (?, ?, ?, 'Peito', 'Strength', 'kg', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`, [id, id, id],
    );
  }
  await deps.treinoRepository.save(Treino.create({ id: 't1', name: 'Treino A', createdAt: AGORA }));
});

describe('com uma sessão aberta', () => {
  beforeEach(async () => {
    await deps.sessaoTreinoRepository.save(SessaoTreino.create({ id: 's1', treinoId: null, treinoNomeSnapshot: 'Livre', dataHoraInicio: AGORA }));
    for (const id of ['se1', 'se2']) {
      await deps.sessaoExercicioRepository.save(SessaoExercicio.create({
        id, sessaoTreinoId: 's1', exercicioId: 'supino', ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito',
        categoriaSnapshot: 'Strength', equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null,
        realizado: false, seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: null,
        metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null,
        distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null,
        substituicaoMotivo: null, nomeOriginalSnapshot: null,
      }));
    }
  });
  const remadas = () => contar("sessao_exercicios WHERE exercicio_id = 'remada' AND deleted_at IS NULL");

  it('adicionar o mesmo exercício duas vezes cria uma linha só', async () => {
    const adicionar = new AddExercicioASessaoUseCase(deps);
    expect(await duasVezes(() => adicionar.execute({ sessaoId: 's1', exercicioId: 'remada' }))).toBe(1);
    expect(remadas()).toBe(1);
  });

  it('substituir dois exercícios pelo mesmo: só o primeiro vale', async () => {
    const substituir = new SubstituirExercicioSessaoUseCase(deps);
    const por = (sessaoExercicioId: string) => () => substituir.execute({ sessaoExercicioId, novoExercicioId: 'remada', motivo: null });
    expect(await duranteOSync(por('se1'), por('se2'))).toBe(1);
    expect(remadas()).toBe(1);
  });

  it('salvar a sessão como treino duas vezes cria um treino só', async () => {
    const salvar = new SalvarSessaoComoTreinoUseCase(deps);
    expect(await duasVezes(() => salvar.execute({ sessaoId: 's1', nome: 'Meu treino' }))).toBe(1);
    expect(contar("treinos WHERE name = 'Meu treino' AND deleted_at IS NULL")).toBe(1);
  });

  it('finalizar duas vezes avisa o personal uma vez só', async () => {
    const aoFinalizar = vi.fn(async () => undefined);
    const finalizar = new FinalizarSessaoUseCase({ ...deps, aoFinalizar });
    expect(await duasVezes(() => finalizar.execute('s1'))).toBe(1);
    expect(aoFinalizar).toHaveBeenCalledTimes(1);
    expect(ativas()).toBe(0);
  });
});

it('adicionar o mesmo exercício ao treino duas vezes mantém a primeira linha, e o segundo pedido diz que ele já está lá', async () => {
  const adicionar = new AddExercicioAoTreinoUseCase(deps);
  const erros: unknown[] = [];
  const pedir = () => adicionar.execute({ treinoId: 't1', exercicioId: 'remada' }).catch((erro: unknown) => { erros.push(erro); });
  await duasVezes(pedir);
  expect(erros).toEqual([expect.any(ExercicioJaNoTreinoError)]);
  expect(db.prepare('SELECT id FROM treino_exercicios').all()).toEqual([{ id: 'id-1' }]);
});

describe('sem sessão aberta', () => {
  it('iniciar duas vezes, livre ou pelo treino, abre uma sessão só', async () => {
    await new AddExercicioAoTreinoUseCase(deps).execute({ treinoId: 't1', exercicioId: 'remada' });
    const livre = new IniciarSessaoLivreUseCase(deps);
    const doTreino = new IniciarSessaoUseCase(deps);
    expect(await duasVezes(() => livre.execute({ nome: 'Livre' }))).toBe(1);
    expect(ativas()).toBe(1);

    db.exec("UPDATE sessao_treinos SET status = 'finalizada'");
    expect(await duasVezes(() => doTreino.execute('t1'))).toBe(1);
    expect(ativas()).toBe(1);
  });

  const prescrita = () => {
    const ficha = {
      id: 'ficha', vinculoId: 'v', versao: 1, publicadaEm: AGORA.toISOString(), nome: 'Ficha', aluno: { id: 'aluno', nome: 'Aluno' },
      autor: { id: 'personal', nome: 'Personal' }, exercicios: [{ id: 'x', nome: 'Exercício X', tipo: 'reps_load', proprio: true }],
    } as PrescricaoRecebida;
    const iniciar = vi.fn(async (_ficha: string, id: string) => { await volta(); return { id, ficha }; });
    return { iniciar, useCase: new IniciarSessaoPrescritaUseCase({ ...deps, prescricoes: { iniciar, descartarAbertas: async () => undefined } }) };
  };

  it('iniciar a mesma ficha do personal duas vezes abre uma sessão, e os dois pedidos recebem a mesma', async () => {
    const { iniciar, useCase } = prescrita();
    const ids: string[] = [];
    expect(await duasVezes(async () => { ids.push((await useCase.execute('ficha')).id); })).toBe(2);
    expect(new Set(ids).size).toBe(1);
    expect([iniciar.mock.calls.length, ativas()]).toEqual([1, 1]);
  });

  it('se outra sessão começa enquanto a ficha é aberta, a ficha não abre a segunda', async () => {
    const { useCase } = prescrita();
    const livre = new IniciarSessaoLivreUseCase(deps);
    expect(await duranteOSync(() => livre.execute({ nome: 'Livre' }), () => useCase.execute('ficha'))).toBe(1);
    expect(ativas()).toBe(1);
  });

  it('um pedido que falhou não impede o seguinte da mesma ficha', async () => {
    const { iniciar, useCase } = prescrita();
    iniciar.mockRejectedValueOnce(new Error('sem rede'));
    await expect(useCase.execute('ficha')).rejects.toThrow('sem rede');
    await useCase.execute('ficha');
    expect(ativas()).toBe(1);
  });
});
