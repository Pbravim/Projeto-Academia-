import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio, ExecucaoExercicioSerie } from '../../../domain/historico/repositories/HistoricoRepository';

import { buildHistoricoProgressaoViewModel } from './buildHistoricoProgressaoViewModel';

const serie = (id: string, cargaKg: number, repeticoes: number): ExecucaoExercicioSerie =>
  ({ id, ordem: 1, cargaKg, repeticoes, tipoSerie: 'valida', observacao: null });
const execucao = (sessaoTreinoId: string, dataExecucao: string, series: ExecucaoExercicioSerie[]): ExecucaoExercicio =>
  ({ sessaoTreinoId, dataExecucao, nomeSnapshot: 'Leg Press 45', series });

describe('buildHistoricoProgressaoViewModel — sessões com 0 kg', () => {
  it('sessão só com 0 kg fica fora do gráfico de um exercício que já teve carga', () => {
    const vm = buildHistoricoProgressaoViewModel([
      execucao('s1', '2026-12-11T10:00:00Z', [serie('a', 120, 8)]),
      execucao('s2', '2026-12-20T10:00:00Z', [serie('b', 0, 30)]),
    ], 'pt-BR');
    expect(vm.charts.carga.map((p) => p.value)).toEqual([120]);
    expect(vm.charts.volume).toHaveLength(1);
  });

  it('exercício só de peso corporal mantém todas as sessões no gráfico', () => {
    const vm = buildHistoricoProgressaoViewModel([
      execucao('s1', '2026-12-11T10:00:00Z', [serie('a', 0, 12)]),
      execucao('s2', '2026-12-20T10:00:00Z', [serie('b', 0, 15)]),
    ], 'pt-BR');
    expect(vm.charts.carga).toHaveLength(2);
  });
});
