import { describe, expect, it } from 'vitest';

import { siglaDoTreino } from './siglaDoTreino';

describe('siglaDoTreino', () => {
  it('usa as três primeiras letras quando nenhum outro treino começa igual', () => {
    expect(siglaDoTreino('Upper A', ['Upper A', 'Lower A'])).toBe('UPP');
    expect(siglaDoTreino('Peito')).toBe('PEI');
  });

  it('diferencia treinos que começam igual pela inicial da última palavra', () => {
    const nomes = ['Lower A', 'Lower B', 'Upper A'];
    expect(siglaDoTreino('Lower A', nomes)).toBe('LOA');
    expect(siglaDoTreino('Lower B', nomes)).toBe('LOB');
    expect(siglaDoTreino('Upper A', nomes)).toBe('UPP');
  });

  it('nome de uma palavra só mantém o começo, mesmo repetido', () => {
    expect(siglaDoTreino('Pernas', ['Pernas', 'Pernada'])).toBe('PER');
  });

  it('o próprio nome repetido na lista não conta como colisão', () => {
    expect(siglaDoTreino('Lower A', ['Lower A', ' Lower A '])).toBe('LOW');
  });
});
