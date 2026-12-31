import type { ExercicioDePrescricao, PrescricaoRecebida, SessaoPrescritaRecebida } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { SQLiteExerciseRepository } from '../../infrastructure/exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { SQLiteSessaoExercicioRepository } from '../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { createTestDatabase } from '../../test/db-setup';

import { IniciarSessaoPrescritaUseCase } from './IniciarSessaoPrescritaUseCase';

const INICIO = '2026-12-30T15:00:00.000Z';
let db: SQLiteDatabaseClient;
let exerciciosDaSessao: SQLiteSessaoExercicioRepository;
let proximo: number;

beforeEach(() => {
  db = createTestDatabase();
  proximo = 0;
  exerciciosDaSessao = new SQLiteSessaoExercicioRepository(db);
});

/** Abre a sessão de uma ficha com estes exercícios e devolve como ficaram gravados, na ordem. */
async function iniciar(exercicios: ExercicioDePrescricao[]) {
  const ficha: PrescricaoRecebida = {
    id: 'ficha', vinculoId: 'vinculo', versao: 1, publicadaEm: INICIO, nome: 'Treino A',
    aluno: { id: 'aluno', nome: 'Aluno' }, autor: { id: 'personal', nome: 'Personal' }, exercicios,
  };
  const confirmada = (id: string): SessaoPrescritaRecebida => ({ id, ficha, iniciadaEm: INICIO, concluidaEm: null, registros: [] });
  const offline = new PrescricoesOffline(new SQLitePrescricoesLocais(db), () => 'aluno', () => ({
    recebidas: async () => [ficha],
    consultar: async () => ficha,
    historico: async () => [],
    iniciar: async (_prescricaoId, id) => confirmada(id),
    sincronizar: async (_prescricaoId, corpo) => ({ ...confirmada(corpo.id), ...corpo }),
  }), () => Date.parse(INICIO));
  const useCase = new IniciarSessaoPrescritaUseCase({
    prescricoes: offline, sessaoTreinoRepository: new SQLiteSessaoTreinoRepository(db), sessaoExercicioRepository: exerciciosDaSessao,
    exerciseRepository: new SQLiteExerciseRepository(db), idGenerator: () => `id-${++proximo}`, now: () => new Date(INICIO), database: db,
  });
  const sessao = await useCase.execute('ficha');
  const gravados = (await exerciciosDaSessao.listBySessaoId(sessao.id)).map((e) => e.toPrimitives()).sort((a, b) => a.ordem - b.ordem);
  return { sessaoId: sessao.id, gravados };
}

const ex = (id: string, recomendacao?: ExercicioDePrescricao['recomendacao'], tipo: ExercicioDePrescricao['tipo'] = 'reps_load'): ExercicioDePrescricao =>
  ({ id, nome: `Exercício ${id}`, tipo, proprio: true, ...(recomendacao ? { recomendacao } : {}) });

describe('ficha do personal na sessão: método, grupo e faixa de repetições', () => {
  it('ficha antiga abre como antes: método normal, sem grupo e sem faixa', async () => {
    const { gravados } = await iniciar([ex('a', { series: 3, repeticoes: 10 }), ex('b')]);
    expect(gravados.map((e) => [e.metodo, e.grupoId, e.execucoesMaximas ?? null])).toEqual([['normal', null, null], ['normal', null, null]]);
    expect(gravados[0].execucoesRecomendadas).toBe(10);
  });

  it('leva o método e a faixa de repetições para o exercício da sessão', async () => {
    const { gravados } = await iniciar([
      ex('a', { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set' }),
      ex('b', { metodo: 'piramide' }),
      ex('c', { metodo: 'rest_pause', repeticoes: 6 }, 'reps_only'),
    ]);
    expect(gravados.map((e) => e.metodo)).toEqual(['drop_set', 'piramide', 'rest_pause']);
    expect(gravados[0]).toMatchObject({ execucoesRecomendadas: 8, execucoesMaximas: 12 });
    expect(gravados[2].execucoesMaximas ?? null).toBeNull();
  });

  it('exercícios vizinhos do mesmo grupo viram um bi-set; grupos diferentes ficam separados', async () => {
    const { sessaoId, gravados } = await iniciar([
      ex('a', { grupo: 1 }), ex('b', { grupo: 1 }), ex('solto'), ex('c', { grupo: 2 }), ex('d', { grupo: 2 }), ex('e', { grupo: 2 }),
    ]);
    const grupos = gravados.map((e) => e.grupoId);
    expect(grupos).toEqual([`${sessaoId}:grupo-1`, `${sessaoId}:grupo-1`, null, `${sessaoId}:grupo-2`, `${sessaoId}:grupo-2`, `${sessaoId}:grupo-2`]);
  });

  it('o mesmo número de grupo em duas sessões não mistura os exercícios de uma com os da outra', async () => {
    const primeira = await iniciar([ex('a', { grupo: 1 }), ex('b', { grupo: 1 })]);
    await db.run(`UPDATE sessao_treinos SET status = 'finalizada', data_hora_fim = ? WHERE id = ?`, [INICIO, primeira.sessaoId]);
    const segunda = await iniciar([ex('a', { grupo: 1 }), ex('b', { grupo: 1 })]);
    expect(segunda.gravados[0].grupoId).not.toBe(primeira.gravados[0].grupoId);
  });

  it('exercício por tempo não entra no grupo: a tela de grupo não registra tempo', async () => {
    const { sessaoId, gravados } = await iniciar([
      ex('a', { grupo: 1 }), ex('prancha', { grupo: 1, duracaoSegundos: 30 }, 'hold'), ex('b', { grupo: 1 }),
      ex('c', { grupo: 2 }), ex('d', { grupo: 2 }), ex('corrida', { grupo: 2 }, 'cardio'),
    ]);
    expect(gravados.map((e) => e.grupoId)).toEqual([null, null, null, `${sessaoId}:grupo-1`, `${sessaoId}:grupo-1`, null]);
  });

  it('no grupo, séries e descanso valem para todos; fora dele, cada um tem o seu', async () => {
    const { gravados } = await iniciar([
      ex('a', { grupo: 1, repeticoes: 8 }), ex('b', { grupo: 1, series: 4, descansoSegundos: 90 }), ex('c', { grupo: 1, series: 2 }),
      ex('solto', { series: 5 }), ex('outro', { descansoSegundos: 30 }),
    ]);
    expect(gravados.map((e) => [e.seriesRecomendadas, e.tempoDescansoSegundos])).toEqual([[4, 90], [4, 90], [4, 90], [5, null], [null, 30]]);
    expect(gravados[0].execucoesRecomendadas).toBe(8);
  });

  it('no grupo, exercício sem carga fica no método normal; faixa acima do teto da sincronização não é levada', async () => {
    const { gravados } = await iniciar([
      ex('a', { grupo: 1, metodo: 'rest_pause' }, 'reps_only'), ex('b', { grupo: 1, metodo: 'drop_set' }),
      ex('c', { repeticoes: 8, repeticoesMax: 1200 }), ex('d', { repeticoes: 8, repeticoesMax: 999 }),
    ]);
    expect(gravados.map((e) => e.metodo)).toEqual(['normal', 'drop_set', 'normal', 'normal']);
    expect(gravados.map((e) => e.execucoesMaximas ?? null)).toEqual([null, null, null, 999]);
  });

  it('dado que não vale é ignorado em vez de quebrar a sessão', async () => {
    const { gravados } = await iniciar([
      // Grupo sem vizinho, método desconhecido e faixa invertida: servidor antigo ou ficha editada por outra versão.
      ex('a', { grupo: 9, metodo: 'superset' as never, repeticoes: 12, repeticoesMax: 8 }),
      ex('b', { repeticoesMax: 12 }),
      ex('c', { grupo: 9 }, 'hold'),
    ]);
    expect(gravados.map((e) => [e.metodo, e.grupoId, e.execucoesMaximas ?? null])).toEqual([['normal', null, null], ['normal', null, null], ['normal', null, null]]);
  });
});
