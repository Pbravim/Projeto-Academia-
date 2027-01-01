import { expect, it } from 'vitest';

import { buildChartGeometry, larguraDoEixoY } from './lineChartGeometry';

it('o rótulo do meio do eixo não traz ruído decimal nem alarga a faixa', () => {
  // (40.2 + 44.6) / 2 = 42.400000000000006 em ponto flutuante.
  const pontos = [{ value: 40.2, label: 'a' }, { value: 44.6, label: 'b' }];
  const kg = (v: number) => `${v} kg`;
  expect(buildChartGeometry(pontos, 200, 100, kg)!.yLabels.map((l) => l.text)).toEqual(['44.6 kg', '42.4 kg', '40.2 kg']);
  expect(larguraDoEixoY(pontos, kg)).toBe(larguraDoEixoY([{ value: 40, label: 'a' }, { value: 44.8, label: 'b' }], kg));
});
