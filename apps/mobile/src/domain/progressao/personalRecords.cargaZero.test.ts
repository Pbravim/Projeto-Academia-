import { describe, expect, it } from 'vitest';

import { buildSessionTableRows } from '../../ui/shared/components/sessionSeriesTableModel';
import type { ExecucaoExercicio } from '../historico/repositories/HistoricoRepository';

import { detectarPRsDaSerie } from './personalRecords';

/** #168: 0 kg nunca é recorde — nem no cartão de PR, nem nas tabelas de séries. */

const historico: ExecucaoExercicio[] = [{
  sessaoTreinoId: 's0', dataExecucao: '2026-01-01T00:00:00Z', nomeSnapshot: 'Flexão',
  series: [{ id: 'h1', ordem: 1, tipoSerie: 'valida', cargaKg: 0, repeticoes: 8, observacao: null }],
}];

describe('recorde com carga 0 kg (#168)', () => {
  it('não detecta PR de repetições em 0 kg', () => {
    const serie = { id: 's1', tipoSerie: 'valida', cargaKg: 0, repeticoes: 20, ordem: 1 };
    expect(detectarPRsDaSerie(serie, historico)).toEqual([]);
  });

  it('não destaca série de 0 kg na tabela de séries', () => {
    const [row] = buildSessionTableRows([{
      id: 's1', dateLabel: 'hoje',
      sets: [{ cargaKg: 0, repeticoes: 8 }, { cargaKg: 0, repeticoes: 10 }],
    }]);
    expect(row.sets.map((s) => s.isBest)).toEqual([false, false]);
  });
});
