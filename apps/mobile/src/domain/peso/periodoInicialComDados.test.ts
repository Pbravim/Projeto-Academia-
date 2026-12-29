import { describe, expect, it } from 'vitest';

import { periodoInicialComDados } from './estatisticasPeso';

describe('periodoInicialComDados', () => {
  const hoje = new Date(2026, 11, 29);

  it('com pesagem recente, abre no período padrão de 30 dias', () => {
    expect(periodoInicialComDados([{ dia: '2026-12-20', pesoKg: 84.9 }], hoje)).toBe(30);
  });

  it('com a última pesagem mais atrás, abre no primeiro período que a alcança', () => {
    expect(periodoInicialComDados([{ dia: '2026-10-15', pesoKg: 84.9 }], hoje)).toBe(90);
    expect(periodoInicialComDados([{ dia: '2025-01-10', pesoKg: 80 }], hoje)).toBe('tudo');
  });

  it('sem pesagem nenhuma, fica no padrão', () => {
    expect(periodoInicialComDados([], hoje)).toBe(30);
  });
});
