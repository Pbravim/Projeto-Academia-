import { describe, expect, it } from 'vitest';

import { buildChartGeometry, CHART_PAD_V } from './lineChartGeometry';

/** #170: com todos os valores iguais, a linha ia colada na base e parecia zero, com a área vazia em cima. */
describe('gráfico com todos os valores iguais', () => {
  const altura = 130;
  const meio = CHART_PAD_V + (altura - CHART_PAD_V * 2) / 2;
  const ponto = (value: number) => ({ value, label: 'x' });

  it('a linha e o rótulo ficam no meio do gráfico', () => {
    const geo = buildChartGeometry([ponto(80), ponto(80), ponto(80)], 300, altura, (v) => `${v} kg`)!;
    expect(geo.dots.map((d) => d.y)).toEqual([meio, meio, meio]);
    expect(geo.yLabels).toEqual([{ text: '80 kg', y: meio }]);
  });

  it('valendo também para a média móvel igual', () => {
    const geo = buildChartGeometry([ponto(80), ponto(80)], 300, altura, String, [80, 80])!;
    expect(geo.secondaryPath).toContain(`M 0 ${meio}`);
  });

  it('com valores diferentes nada muda: o menor na base e o maior no topo', () => {
    const geo = buildChartGeometry([ponto(80), ponto(100)], 300, altura, String)!;
    expect(geo.dots.map((d) => d.y)).toEqual([altura - CHART_PAD_V, CHART_PAD_V]);
  });
});
