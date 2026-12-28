import { describe, expect, it } from 'vitest';

import { buildChartGeometry, CHART_PAD_V } from './lineChartGeometry';

const fmt = (v: number) => String(v);
const pontos = [{ value: 80, label: 'a' }, { value: 82, label: 'b' }, { value: 84, label: 'c' }];

describe('buildChartGeometry com série secundária', () => {
  it('sem a série, a geometria é a de antes e não há linha secundária', () => {
    const base = buildChartGeometry(pontos, 200, 100, fmt);
    expect(base).not.toBeNull();
    expect(base).not.toHaveProperty('secondaryPath');
  });

  it('série dentro da faixa não muda a escala da linha principal', () => {
    const base = buildChartGeometry(pontos, 200, 100, fmt);
    const comSerie = buildChartGeometry(pontos, 200, 100, fmt, [null, 81, 83]);
    expect(comSerie?.dots).toEqual(base?.dots);
    expect(comSerie?.linePath).toBe(base?.linePath);
  });

  it('pula posições sem valor e desenha pelos pontos restantes, alinhados por índice', () => {
    const geo = buildChartGeometry(pontos, 200, 100, fmt, [null, 82, 84]);
    // começa no x do índice 1 (meio) e na altura do valor 82, igual ao ponto principal
    expect(geo?.secondaryPath?.startsWith(`M 100 ${geo.dots[1].y}`)).toBe(true);
    expect(geo?.secondaryPath?.endsWith(`200 ${geo.dots[2].y}`)).toBe(true);
  });

  it('valor secundário fora da faixa amplia a escala em vez de sair do gráfico', () => {
    const geo = buildChartGeometry(pontos, 200, 100, fmt, [90, 90, 90]);
    expect(geo?.yLabels[0]).toEqual({ text: '90', y: CHART_PAD_V });
    expect(geo?.dots[2].y).toBeGreaterThan(CHART_PAD_V);
  });

  it('com menos de dois valores não há linha, e null nunca vira zero', () => {
    const geo = buildChartGeometry(pontos, 200, 100, fmt, [null, null, 83]);
    expect(geo?.secondaryPath).toBe('');
    expect(geo?.yLabels[2].text).toBe('80');
  });
});
