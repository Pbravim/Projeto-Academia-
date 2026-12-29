import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio } from '../historico/repositories/HistoricoRepository';

import { sessoesAnterioresDoExercicio } from './sessoesAnteriores';

const sessao = (id: string, data: string, series: [number, number][]): ExecucaoExercicio => ({
  sessaoTreinoId: id, dataExecucao: data, nomeSnapshot: 'Leg Press',
  series: series.map(([cargaKg, repeticoes], i) => ({ id: `${id}-${i}`, ordem: i + 1, cargaKg, repeticoes, tipoSerie: 'valida' as const, observacao: null })),
});

describe('sessoesAnterioresDoExercicio — sessão registrada só com 0 kg', () => {
  it('não vira referência quando o exercício já teve carga', () => {
    const historico = [
      sessao('zero', '2026-12-20T12:00:00Z', [[0, 12]]),
      sessao('carga', '2026-12-11T12:00:00Z', [[120, 8], [120, 8]]),
    ];

    expect(sessoesAnterioresDoExercicio(historico, 4).map((s) => s.sessaoTreinoId)).toEqual(['carga']);
  });

  it('continua valendo quando só parte das séries é de 0 kg', () => {
    const historico = [
      sessao('mista', '2026-12-20T12:00:00Z', [[0, 12], [100, 8]]),
      sessao('carga', '2026-12-11T12:00:00Z', [[120, 8]]),
    ];

    expect(sessoesAnterioresDoExercicio(historico, 4).map((s) => s.sessaoTreinoId)).toEqual(['mista', 'carga']);
  });

  it('exercício de peso corporal, que nunca teve carga, mantém todas as sessões', () => {
    const historico = [
      sessao('b', '2026-12-20T12:00:00Z', [[0, 12]]),
      sessao('a', '2026-12-11T12:00:00Z', [[0, 10]]),
    ];

    expect(sessoesAnterioresDoExercicio(historico, 4).map((s) => s.sessaoTreinoId)).toEqual(['b', 'a']);
  });
});
