import { describe, expect, it } from 'vitest';

import { formatDescanso, resumoPrescricao } from './resumoPrescricao';

describe('formatDescanso', () => {
  it('mostra minutos inteiros, minutos com segundos e só segundos', () => {
    expect(formatDescanso(180)).toBe('3 min');
    expect(formatDescanso(90)).toBe('1 min 30 s');
    expect(formatDescanso(45)).toBe('45 s');
  });
});

describe('resumoPrescricao', () => {
  it('junta séries × repetições, carga e descanso', () => {
    expect(resumoPrescricao({ series: '3', repeticoes: '10', carga: '22.5', descanso: '180' }, 'pt-BR')).toBe('3 × 10 · 22,5 kg · 3 min');
  });

  it('deixa de fora o que está vazio', () => {
    expect(resumoPrescricao({ series: '3', repeticoes: '10', carga: '', descanso: '' }, 'pt-BR')).toBe('3 × 10');
    expect(resumoPrescricao({ series: '', repeticoes: '12', carga: '', descanso: '60' }, 'pt-BR')).toBe('× 12 · 1 min');
  });

  it('dentro de um grupo, séries e descanso são do grupo e não aparecem', () => {
    expect(resumoPrescricao({ series: '3', repeticoes: '10', carga: '20', descanso: '90' }, 'pt-BR', true)).toBe('× 10 · 20 kg');
  });

  it('sem nada preenchido não há resumo', () => {
    expect(resumoPrescricao({ series: '', repeticoes: '', carga: '', descanso: '' }, 'pt-BR')).toBeNull();
  });
});
