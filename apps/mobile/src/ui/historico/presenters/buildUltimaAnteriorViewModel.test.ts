import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio, ExecucaoExercicioSerie } from '../../../domain/historico/repositories/HistoricoRepository';

import { buildUltimaAnteriorViewModel } from './buildUltimaAnteriorViewModel';

const serie = (id: string, ordem: number, cargaKg: number, repeticoes: number): ExecucaoExercicioSerie =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie: 'valida', observacao: null });
const execucao = (sessaoTreinoId: string, dataExecucao: string, series: ExecucaoExercicioSerie[]): ExecucaoExercicio =>
  ({ sessaoTreinoId, dataExecucao, nomeSnapshot: 'Supino', series });

describe('buildUltimaAnteriorViewModel', () => {
  it('mostra a série mais pesada da última sessão, a da anterior e a variação em carga', () => {
    const vm = buildUltimaAnteriorViewModel([
      execucao('s1', '2026-12-09T10:00:00Z', [serie('a', 1, 20, 8), serie('b', 2, 20, 8)]),
      execucao('s2', '2026-12-28T10:00:00Z', [serie('c', 1, 25, 6), serie('d', 2, 25, 5)]),
    ], 'pt-BR');
    expect(vm).toEqual({
      ultima: { data: '28/12', serie: '25 kg × 6' },
      anterior: { data: '09/12', serie: '20 kg × 8' },
      variacao: { direcao: 'subiu', texto: '↑ 5 kg' },
    });
  });

  it('com uma sessão só não há anterior nem variação', () => {
    const vm = buildUltimaAnteriorViewModel([execucao('s1', '2026-12-09T10:00:00Z', [serie('a', 1, 20, 8)])], 'pt-BR');
    expect(vm?.anterior).toBeNull();
    expect(vm?.variacao).toBeNull();
  });

  it('sem execução não há o que mostrar', () => {
    expect(buildUltimaAnteriorViewModel([], 'pt-BR')).toBeNull();
  });
});
