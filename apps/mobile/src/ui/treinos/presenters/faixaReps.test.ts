import { describe, expect, it } from 'vitest';

import { faixaComoTexto, formatFaixa, interpretarFaixa } from './faixaReps';
import { resumoPrescricao } from './resumoPrescricao';

describe('interpretarFaixa', () => {
  it('teto acima do piso e esforço de 0 a 5 valem', () => {
    expect(interpretarFaixa('8', { max: '12', rir: '2' })).toEqual({ execucoesMaximas: 12, rirAlvo: 2 });
    expect(interpretarFaixa('8', { max: ' 12 ', rir: '0' })).toEqual({ execucoesMaximas: 12, rirAlvo: 0 });
  });

  it('teto igual ou abaixo do piso, ou sem piso, não vira faixa', () => {
    expect(interpretarFaixa('8', { max: '8', rir: '' }).execucoesMaximas).toBeNull();
    expect(interpretarFaixa('8', { max: '6', rir: '' }).execucoesMaximas).toBeNull();
    expect(interpretarFaixa('', { max: '12', rir: '' }).execucoesMaximas).toBeNull();
  });

  it('esforço fora de 0 a 5 e texto que não é número inteiro são ignorados', () => {
    expect(interpretarFaixa('8', { max: 'abc', rir: '6' })).toEqual({ execucoesMaximas: null, rirAlvo: null });
    expect(interpretarFaixa('8', { max: '10.5', rir: '-1' })).toEqual({ execucoesMaximas: null, rirAlvo: null });
    expect(interpretarFaixa('8', { max: '', rir: '' })).toEqual({ execucoesMaximas: null, rirAlvo: null });
  });
});

describe('faixaComoTexto e formatFaixa', () => {
  it('valores viram texto do campo; ausente ou nulo vira vazio', () => {
    expect(faixaComoTexto({ execucoesMaximas: 12, rirAlvo: 0 })).toEqual({ max: '12', rir: '0' });
    expect(faixaComoTexto({})).toEqual({ max: '', rir: '' });
    expect(faixaComoTexto({ execucoesMaximas: null, rirAlvo: null })).toEqual({ max: '', rir: '' });
  });

  it('mostra a faixa só quando o teto passa do piso', () => {
    expect(formatFaixa(8, 12)).toBe('8–12');
    expect(formatFaixa(8, null)).toBe('8');
    expect(formatFaixa(8, undefined)).toBe('8');
    expect(formatFaixa(8, 8)).toBe('8');
  });
});

describe('resumoPrescricao com faixa e esforço', () => {
  const base = { series: '3', repeticoes: '8', carga: '20', descanso: '90' };

  it('sem os campos novos, o resumo é o de sempre', () => {
    expect(resumoPrescricao(base, 'pt-BR')).toBe('3 × 8 · 20 kg · 1 min 30 s');
  });

  it('mostra a faixa e o esforço alvo', () => {
    expect(resumoPrescricao({ ...base, repeticoesMax: '12', rir: '2' }, 'pt-BR')).toBe('3 × 8–12 · 20 kg · RIR 2 · 1 min 30 s');
    expect(resumoPrescricao({ ...base, series: '', repeticoesMax: '12' }, 'pt-BR')).toBe('× 8–12 · 20 kg · 1 min 30 s');
  });

  it('teto inválido não aparece', () => {
    expect(resumoPrescricao({ ...base, repeticoesMax: '6', rir: '9' }, 'pt-BR')).toBe('3 × 8 · 20 kg · 1 min 30 s');
  });
});
