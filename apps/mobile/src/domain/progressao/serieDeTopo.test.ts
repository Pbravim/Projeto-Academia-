import { describe, expect, it } from 'vitest';

import { serieDeTopo, variacaoDeTopo } from './serieDeTopo';

describe('serieDeTopo', () => {
  it('é a série mais pesada, e no empate de carga a de mais repetições', () => {
    expect(serieDeTopo([{ cargaKg: 20, repeticoes: 12 }, { cargaKg: 25, repeticoes: 5 }, { cargaKg: 25, repeticoes: 6 }]))
      .toEqual({ cargaKg: 25, repeticoes: 6 });
  });

  it('sem série não há topo', () => {
    expect(serieDeTopo([])).toBeNull();
  });
});

describe('variacaoDeTopo', () => {
  it('compara primeiro pela carga', () => {
    expect(variacaoDeTopo({ cargaKg: 25, repeticoes: 6 }, { cargaKg: 20, repeticoes: 8 })).toEqual({ tipo: 'carga', valor: 5 });
    expect(variacaoDeTopo({ cargaKg: 17.5, repeticoes: 8 }, { cargaKg: 20, repeticoes: 8 })).toEqual({ tipo: 'carga', valor: -2.5 });
  });

  it('com a mesma carga, compara pelas repetições', () => {
    expect(variacaoDeTopo({ cargaKg: 20, repeticoes: 10 }, { cargaKg: 20, repeticoes: 8 })).toEqual({ tipo: 'repeticoes', valor: 2 });
  });

  it('carga e repetições iguais: igual', () => {
    expect(variacaoDeTopo({ cargaKg: 20, repeticoes: 8 }, { cargaKg: 20, repeticoes: 8 })).toEqual({ tipo: 'igual' });
  });
});
