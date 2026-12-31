import type { RegistroPesoSyncRow, SyncChanges, SyncRequest, SyncResponse, TreinoSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SessaoExercicio } from '../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino } from '../../domain/sessoes/entities/SessaoTreino';
import { createTestDatabase } from '../../test/db-setup';
import { SQLiteExerciseAlternativeSyncRepository } from '../exercises/SQLiteExerciseAlternativeSyncRepository';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteRegistroPesoRepository } from '../peso/SQLiteRegistroPesoRepository';
import { SQLiteSerieRegistradaRepository } from '../sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { SYNC_CURSOR_KEY, SyncEngine } from './SyncEngine';

const T = '2026-07-01T10:00:00.000Z';
const vazio = (): SyncChanges => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});
const falha = (status: number) => Object.assign(new Error(`Sync failed: ${status}`), { status });

/** Guarda o que recebe, recusa filho sem pai e devolve o próprio lote, como a API faz. */
function servidor() {
  const sessoes = new Set<string>();
  const exercicios = new Set<string>();
  const pedidos: SyncRequest[] = [];
  const responder = async (pedido: SyncRequest): Promise<SyncResponse> => {
    pedidos.push(pedido);
    const { sessaoTreinos, sessaoExercicios } = pedido.changes;
    sessaoTreinos.forEach((s) => sessoes.add(s.id));
    const aceitos = sessaoExercicios.filter((e) => sessoes.has(e.sessaoTreinoId));
    aceitos.forEach((e) => exercicios.add(e.id));
    return { serverChanges: { ...vazio(), sessaoTreinos, sessaoExercicios: aceitos }, newCursor: `c${pedidos.length}` };
  };
  return { sync: vi.fn(responder), responder, pedidos, sessoes, exercicios };
}

describe('SyncEngine — backup grande em lotes (SQLite real)', () => {
  const SESSOES = 60;
  const POR_SESSAO = 8;
  let db: SQLiteDatabaseClient;
  let guardado: Map<string, string>;

  const montar = (sync: (pedido: SyncRequest) => Promise<SyncResponse>) => new SyncEngine(
    { sync },
    { getItem: async (k) => guardado.get(k) ?? null, setItem: async (k, v) => { guardado.set(k, v); } },
    new SQLiteExerciseRepository(db), new SQLiteTreinoRepository(db), new SQLiteTreinoExercicioRepository(db),
    new SQLiteSessaoTreinoRepository(db), new SQLiteSessaoExercicioRepository(db), new SQLiteSerieRegistradaRepository(db),
    new SQLiteSerieSegmentoRepository(db), new SQLiteRegistroPesoRepository(db), new SQLiteExerciseAlternativeSyncRepository(db),
    db, { attempts: 1, baseDelayMs: 0 },
  );
  const pendentes = async (tabela: 'sessao_treinos' | 'sessao_exercicios') =>
    (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabela} WHERE dirty = 1`))?.n;

  beforeEach(async () => {
    db = createTestDatabase();
    guardado = new Map();
    const sessoes = new SQLiteSessaoTreinoRepository(db);
    const exercicios = new SQLiteSessaoExercicioRepository(db);
    for (let i = 0; i < SESSOES; i += 1) {
      await sessoes.save(SessaoTreino.restore({
        id: `st-${i}`, treinoId: null, treinoNomeSnapshot: 'Treino A', dataHoraInicio: T, dataHoraFim: T, status: 'finalizada',
      }));
      for (let j = 0; j < POR_SESSAO; j += 1) {
        await exercicios.save(SessaoExercicio.restore({
          id: `se-${i}-${j}`, sessaoTreinoId: `st-${i}`, exercicioId: `ex-${j}`, ordem: j + 1, nomeSnapshot: 'Supino reto com barra',
          grupoMuscularSnapshot: 'Peito', categoriaSnapshot: 'Composto', equipamentoSnapshot: 'Barra', musculoAlvoSnapshot: [],
          movementPatternSnapshot: null, realizado: true, seriesRecomendadas: 3, execucoesRecomendadas: 10, cargaPadrao: null,
          tempoDescansoSegundos: 60, metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'peso_reps', duracaoRecomendadaSegundos: null,
          distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null, substituicaoMotivo: null,
          nomeOriginalSnapshot: null,
        }));
      }
    }
  });

  it('envia tudo em pedidos pequenos, encadeando o cursor, e nada fica pendente', async () => {
    const api = servidor();
    await montar(api.sync).run();

    expect(api.pedidos.length).toBeGreaterThan(1);
    for (const pedido of api.pedidos) expect(JSON.stringify(pedido).length).toBeLessThanOrEqual(200_000);
    expect(api.pedidos.map((p) => p.since)).toEqual([null, ...api.pedidos.slice(1).map((_, i) => `c${i + 1}`)]);
    expect(api.sessoes.size).toBe(SESSOES);
    expect(api.exercicios.size).toBe(SESSOES * POR_SESSAO);
    expect(await pendentes('sessao_treinos')).toBe(0);
    expect(await pendentes('sessao_exercicios')).toBe(0);
    expect(guardado.get(SYNC_CURSOR_KEY)).toBe(`c${api.pedidos.length}`);
  });

  it.each([
    ['o servidor recusa', () => falha(413), true],
    ['a rede cai', () => new TypeError('Network request failed'), false],
  ])('quando %s no segundo lote, o primeiro fica confirmado e o resto sobe na próxima vez', async (_caso, erro, lanca) => {
    const api = servidor();
    api.sync.mockImplementationOnce(api.responder).mockImplementationOnce(async () => { throw erro(); });
    const engine = montar(api.sync);

    if (lanca) await expect(engine.run()).rejects.toThrow('413');
    else await engine.run();

    expect(api.sync).toHaveBeenCalledTimes(2);
    const confirmados = api.exercicios.size;
    expect(confirmados).toBeGreaterThan(0);
    expect(await pendentes('sessao_treinos')).toBe(0);
    expect(await pendentes('sessao_exercicios')).toBe(SESSOES * POR_SESSAO - confirmados);
    expect(guardado.get(SYNC_CURSOR_KEY)).toBe('c1');

    await engine.run();
    // Só o que faltava volta a sair, a partir do cursor já confirmado.
    expect(api.pedidos[1].since).toBe('c1');
    expect(api.pedidos.slice(1).flatMap((p) => p.changes.sessaoExercicios)).toHaveLength(SESSOES * POR_SESSAO - confirmados);
    expect(api.exercicios.size).toBe(SESSOES * POR_SESSAO);
    expect(await pendentes('sessao_exercicios')).toBe(0);
  });
});

describe('SyncEngine — lotes e o que já existia', () => {
  const treino = (i: number): TreinoSyncRow => ({ id: `t-${i}`, name: 'x'.repeat(200), objetivo: null, createdAt: T, updatedAt: T, deletedAt: null });
  const treinos = Array.from({ length: 600 }, (_, i) => treino(i));
  const peso = { id: 'p1' } as RegistroPesoSyncRow;

  function montar(sync: (pedido: SyncRequest) => Promise<SyncResponse>) {
    const repo = (linhas: unknown[] = []) => ({ getDirty: vi.fn(async () => linhas as never[]), applyServerRows: vi.fn(async () => undefined) });
    const treinoRepo = repo(treinos);
    const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
    const engine = new SyncEngine(
      { sync }, storage, repo(), treinoRepo, repo(), repo(), repo(), repo(), repo(), repo([peso]), repo(), undefined, { attempts: 1, baseDelayMs: 0 },
    );
    return { engine, treinoRepo };
  }

  it('só trata como recibo de arquivamento a ficha que foi no próprio lote', async () => {
    // Os primeiros lotes já trazem de volta uma ficha que só sai no último: não é resposta ao envio dela.
    const ultima = treinos[599];
    const { engine, treinoRepo } = montar(async () => ({ serverChanges: { ...vazio(), treinos: [ultima] }, newCursor: 'c' }));
    await engine.run();
    const enviados = treinoRepo.applyServerRows.mock.calls.map((chamada) => (chamada as unknown as [unknown, TreinoSyncRow[]])[1]);
    expect(enviados.length).toBeGreaterThan(1);
    for (const anterior of enviados.slice(0, -1)) expect(anterior).not.toContain(ultima);
    expect(enviados.at(-1)).toContain(ultima);
  });

  it('erro ao gravar a resposta não passa por falta de rede: aparece e interrompe os lotes', async () => {
    const sync = vi.fn(async () => ({ serverChanges: { ...vazio(), treinos: [treinos[0]] }, newCursor: 'c' }));
    const { engine, treinoRepo } = montar(sync);
    treinoRepo.applyServerRows.mockRejectedValue(new TypeError('defeito local'));
    await expect(engine.run()).rejects.toThrow('defeito local');
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('avisa as telas uma vez só, mesmo quando um lote seguinte falha', async () => {
    let pedidos = 0;
    const { engine } = montar(async () => {
      pedidos += 1;
      if (pedidos === 2) throw falha(500);
      return { serverChanges: { ...vazio(), treinos: [treinos[0]] }, newCursor: 'c' };
    });
    const ouvinte = vi.fn();
    engine.subscribeTreinos(ouvinte);
    await expect(engine.run()).rejects.toThrow('500');
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });
});
