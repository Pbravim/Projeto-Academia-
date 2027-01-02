import { describe, expect, it } from 'vitest';

import { proximaCarga } from '../../domain/progressao/sugestaoDoBloco';

import { passoDaCarga, passoDasReps } from './estadoDoFormulario';

/** #315, fatia 5: 1 kg até 20 kg e 2,5 kg acima, a regra da sugestão do bloco. */
describe('passoDaCarga', () => {
  it.each([
    [0, 1], [1, 2], [2.5, 3.5], [19, 20], [19.5, 20.5], [20, 22.5], [22.5, 25], [41.3, 43.8], [200, 202.5],
  ])('aumentar: %s kg vira %s kg', (de, para) => {
    expect(passoDaCarga(de, 1)).toBe(para);
  });

  it.each([
    [22.5, 20], [21, 18.5], [20, 19], [19, 18], [1, 0], [0.5, 0], [0, 0], [41.3, 38.8],
  ])('diminuir: %s kg vira %s kg', (de, para) => {
    expect(passoDaCarga(de, -1)).toBe(para);
  });

  it('campo vazio ou que não é número parte de zero', () => {
    expect(passoDaCarga(Number.NaN, 1)).toBe(1);
    expect(passoDaCarga(Number.NaN, -1)).toBe(0);
    expect(passoDaCarga(-3, 1)).toBe(1);
  });

  it('não acumula ruído de ponto flutuante', () => {
    expect(passoDaCarga(40.1, 1)).toBe(42.6);
    expect(passoDaCarga(1.1, 1)).toBe(2.1);
  });

  it('o aumento é o mesmo da sugestão do bloco', () => {
    for (const carga of [1, 19, 20, 40]) expect(passoDaCarga(carga, 1)).toBe(proximaCarga(carga, []));
  });
});

describe('passoDasReps', () => {
  it.each([[8, 1, 9], [8, -1, 7], [1, -1, 1], [30, 1, 31]] as const)('%s com %s vira %s', (de, direcao, para) => {
    expect(passoDasReps(de, direcao)).toBe(para);
  });

  it('campo vazio vira 1', () => {
    expect(passoDasReps(Number.NaN, 1)).toBe(1);
    expect(passoDasReps(Number.NaN, -1)).toBe(1);
  });
});
