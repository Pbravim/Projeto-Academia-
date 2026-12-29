import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio, ExecucaoExercicioSerie } from '../historico/repositories/HistoricoRepository';

import { cargaDeReferencia } from './sessoesAnteriores';

const serie = (id: string, cargaKg: number, repeticoes: number, ordem: number): ExecucaoExercicioSerie =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie: 'valida', observacao: null });

const execucao = (sessaoTreinoId: string, dataExecucao: string, series: ExecucaoExercicioSerie[]): ExecucaoExercicio =>
  ({ sessaoTreinoId, dataExecucao, nomeSnapshot: 'Agachamento', series });

describe('cargaDeReferencia', () => {
  const historico = [
    execucao('antiga', '2026-12-01T10:00:00Z', [serie('a1', 10, 12, 1)]),
    execucao('ultima', '2026-12-11T10:00:00Z', [serie('u1', 20, 12, 1), serie('u2', 22.5, 10, 2)]),
  ];

  it('abre na carga da série de mesma posição da última sessão', () => {
    expect(cargaDeReferencia(historico, 0)).toBe(20);
    expect(cargaDeReferencia(historico, 1)).toBe(22.5);
  });

  it('passando do número de séries da última sessão, repete a carga da última série dela', () => {
    expect(cargaDeReferencia(historico, 5)).toBe(22.5);
  });

  it('sem histórico não há referência', () => {
    expect(cargaDeReferencia([], 0)).toBeNull();
  });
});
