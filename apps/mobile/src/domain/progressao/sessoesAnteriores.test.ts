import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio, ExecucaoExercicioSerie } from '../historico/repositories/HistoricoRepository';

import { compararSerie, sessoesAnterioresDoExercicio } from './sessoesAnteriores';

const serie = (id: string, ordem: number, cargaKg: number, repeticoes: number, tipoSerie: 'valida' | 'aquecimento' = 'valida'): ExecucaoExercicioSerie =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie, observacao: null });

const execucao = (sessaoTreinoId: string, dataExecucao: string, series: ExecucaoExercicioSerie[]): ExecucaoExercicio =>
  ({ sessaoTreinoId, dataExecucao, nomeSnapshot: 'Supino', series });

describe('sessoesAnterioresDoExercicio', () => {
  it('devolve da sessão mais recente para a mais antiga', () => {
    const historico = [
      execucao('s1', '2026-12-10T10:00:00Z', [serie('a', 1, 50, 8)]),
      execucao('s3', '2026-12-24T10:00:00Z', [serie('c', 1, 60, 8)]),
      execucao('s2', '2026-12-17T10:00:00Z', [serie('b', 1, 55, 8)]),
    ];

    expect(sessoesAnterioresDoExercicio(historico, 4).map((s) => s.sessaoTreinoId)).toEqual(['s3', 's2', 's1']);
  });

  it('mantém as séries na ordem em que foram feitas', () => {
    const historico = [execucao('s1', '2026-12-10T10:00:00Z', [serie('b', 2, 60, 6), serie('a', 1, 60, 8), serie('c', 3, 55, 8)])];

    expect(sessoesAnterioresDoExercicio(historico, 4)[0].series).toEqual([
      { cargaKg: 60, repeticoes: 8 }, { cargaKg: 60, repeticoes: 6 }, { cargaKg: 55, repeticoes: 8 },
    ]);
  });

  it('ignora aquecimento e sessão sem série válida', () => {
    const historico = [
      execucao('s2', '2026-12-17T10:00:00Z', [serie('x', 1, 20, 15, 'aquecimento')]),
      execucao('s1', '2026-12-10T10:00:00Z', [serie('w', 1, 20, 15, 'aquecimento'), serie('a', 2, 60, 8)]),
    ];

    expect(sessoesAnterioresDoExercicio(historico, 4)).toEqual([
      { sessaoTreinoId: 's1', dataExecucao: '2026-12-10T10:00:00Z', series: [{ cargaKg: 60, repeticoes: 8 }] },
    ]);
  });

  it('junta o exercício repetido na mesma sessão sem contar série duas vezes', () => {
    const historico = [
      execucao('s1', '2026-12-10T10:00:00Z', [serie('a', 1, 60, 8)]),
      execucao('s1', '2026-12-10T10:00:00Z', [serie('a', 1, 60, 8), serie('b', 2, 60, 7)]),
    ];

    const sessoes = sessoesAnterioresDoExercicio(historico, 4);
    expect(sessoes).toHaveLength(1);
    expect(sessoes[0].series).toHaveLength(2);
  });

  it('respeita o limite de sessões', () => {
    const historico = [1, 2, 3, 4, 5].map((n) => execucao(`s${n}`, `2026-12-0${n}T10:00:00Z`, [serie(`a${n}`, 1, 50, 8)]));

    expect(sessoesAnterioresDoExercicio(historico, 2).map((s) => s.sessaoTreinoId)).toEqual(['s5', 's4']);
  });

  it('sem histórico devolve lista vazia', () => {
    expect(sessoesAnterioresDoExercicio([], 4)).toEqual([]);
  });
});

describe('compararSerie', () => {
  const anterior = { cargaKg: 60, repeticoes: 8 };

  it.each([
    ['mesma carga e mesmas repetições', { cargaKg: 60, repeticoes: 8 }, 'igual'],
    ['mais repetições na mesma carga', { cargaKg: 60, repeticoes: 9 }, 'acima'],
    ['mais carga com as mesmas repetições', { cargaKg: 62.5, repeticoes: 8 }, 'acima'],
    ['menos repetições na mesma carga', { cargaKg: 60, repeticoes: 7 }, 'abaixo'],
    ['menos carga com as mesmas repetições', { cargaKg: 55, repeticoes: 8 }, 'abaixo'],
    ['mais carga e bem menos repetições (força estimada menor)', { cargaKg: 62.5, repeticoes: 4 }, 'abaixo'],
    ['mais carga e uma repetição a menos (força estimada maior)', { cargaKg: 65, repeticoes: 7 }, 'acima'],
    ['menos carga e muito mais repetições (força estimada maior)', { cargaKg: 55, repeticoes: 12 }, 'acima'],
  ] as const)('%s', (_caso, atual, esperado) => {
    expect(compararSerie(atual, anterior)).toBe(esperado);
  });
});
