import { describe, expect, it } from 'vitest';

import { formatDecorrido, minutosDecorridos } from './tempoDecorrido';

describe('tempo decorrido da sessão', () => {
  const inicio = '2026-12-29T12:03:00.000Z';

  it('conta minutos inteiros desde o início', () => {
    expect(minutosDecorridos(inicio, Date.parse('2026-12-29T12:45:59.000Z'))).toBe(42);
  });

  it('relógio atrasado não gera tempo negativo, e data inválida não gera tempo', () => {
    expect(minutosDecorridos(inicio, Date.parse('2026-12-29T12:00:00.000Z'))).toBe(0);
    expect(minutosDecorridos('ontem', Date.now())).toBeNull();
  });

  it('mostra minutos até uma hora e horas com minutos depois', () => {
    expect(formatDecorrido(0)).toBe('0 min');
    expect(formatDecorrido(59)).toBe('59 min');
    expect(formatDecorrido(65)).toBe('1 h 05 min');
    expect(formatDecorrido(308)).toBe('5 h 08 min');
  });
});
