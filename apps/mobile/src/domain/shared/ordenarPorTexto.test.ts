import { afterEach, describe, expect, it, vi } from 'vitest';

import { ordenarPorTexto } from './ordenarPorTexto';

afterEach(() => vi.restoreAllMocks());

describe('ordenarPorTexto', () => {
  it('ordena ignorando acento e caixa, como a ordenação pt-BR', () => {
    const nomes = ['Supino', 'Élevação', 'agachamento', 'Elevacao lateral', 'Ábdominal', 'Barra'];
    expect(ordenarPorTexto(nomes, (n) => n)).toEqual(
      [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    );
  });

  it('não muda a lista recebida', () => {
    const nomes = ['b', 'a'];
    ordenarPorTexto(nomes, (n) => n);
    expect(nomes).toEqual(['b', 'a']);
  });

  it('mantém a ordem de entrada entre textos idênticos', () => {
    const itens = [{ id: 1, nome: 'Rosca' }, { id: 2, nome: 'Rosca' }, { id: 3, nome: 'Agachamento' }];
    expect(ordenarPorTexto(itens, (i) => i.nome).map((i) => i.id)).toEqual([3, 1, 2]);
  });

  it('desempata texto com e sem acento de forma estável e determinística', () => {
    expect(ordenarPorTexto(['Média', 'Media'], (n) => n)).toEqual(['Media', 'Média']);
    expect(ordenarPorTexto(['Media', 'Média'], (n) => n)).toEqual(['Media', 'Média']);
  });

  it('não usa localeCompare — no Hermes cada chamada custa caro e a lista tem 500+ itens', () => {
    const espiao = vi.spyOn(String.prototype, 'localeCompare');
    ordenarPorTexto(['c', 'á', 'B', 'a'], (n) => n);
    expect(espiao).not.toHaveBeenCalled();
  });
});
