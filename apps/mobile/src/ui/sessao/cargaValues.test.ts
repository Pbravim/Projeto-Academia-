import { describe, expect, it } from 'vitest';

import { cargaEstaNoSeletor, KG_VALUES, kgToIndex } from './cargaValues';

describe('cargas do seletor', () => {
  it('até 20 kg vai de 1 em 1 e de 2,5 em 2,5', () => {
    expect(KG_VALUES.filter((kg) => kg >= 1 && kg <= 20)).toEqual([
      1, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 11, 12, 12.5, 13, 14, 15, 16, 17, 17.5, 18, 19, 20,
    ]);
  });

  it('começa em 0 e, acima de 20 kg, segue de 2,5 em 2,5 até 200', () => {
    expect(KG_VALUES[0]).toBe(0);
    expect(KG_VALUES.filter((kg) => kg > 20).slice(0, 4)).toEqual([22.5, 25, 27.5, 30]);
    expect(KG_VALUES[KG_VALUES.length - 1]).toBe(200);
    expect(KG_VALUES.filter((kg) => kg > 20).every((kg) => kg % 2.5 === 0)).toBe(true);
  });

  it('não repete carga e fica em ordem crescente', () => {
    expect(new Set(KG_VALUES).size).toBe(KG_VALUES.length);
    expect([...KG_VALUES].sort((a, b) => a - b)).toEqual([...KG_VALUES]);
  });

  it.each([[0, 0], [1, 1], [2.5, 2.5], [7, 7], [17.5, 17.5], [60, 60], [200, 200]])(
    'carga %s do seletor volta para ela mesma', (kg, esperado) => {
      expect(KG_VALUES[kgToIndex(kg)]).toBe(esperado);
    },
  );

  it.each([[21, 20], [23.9, 25], [61, 60], [999, 200], [-5, 0]])(
    'carga %s fora do seletor cai na mais próxima (%s)', (kg, esperado) => {
      expect(KG_VALUES[kgToIndex(kg)]).toBe(esperado);
    },
  );

  it('sabe dizer se a carga existe no seletor', () => {
    expect(cargaEstaNoSeletor(7)).toBe(true);
    expect(cargaEstaNoSeletor(22.5)).toBe(true);
    expect(cargaEstaNoSeletor(21)).toBe(false);
    expect(cargaEstaNoSeletor(62)).toBe(false);
  });
});
