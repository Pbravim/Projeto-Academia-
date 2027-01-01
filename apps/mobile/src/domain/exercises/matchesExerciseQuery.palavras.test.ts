import { describe, expect, it } from 'vitest';

import { type ExerciseQueryFields, matchesExerciseQuery, primeiroOsExatos } from './matchesExerciseQuery';

const campos = (over: Partial<ExerciseQueryFields>): ExerciseQueryFields => ({
  name: 'Elevacao Lateral na Maquina', nameVariations: ['Lateral Raise Machine'], groupMuscles: ['Ombros'],
  equipment: 'Maquina', primaryEquipment: 'Cable', secondaryEquipment: null, ...over,
});

describe('matchesExerciseQuery — por palavras', () => {
  it.each([
    'elevacao lateral maquina', 'Elevação lateral máquina', 'elevacao lateral na maquina', 'maquina elevacao lateral',
    'elevação com máquina', 'elev lat maq', 'lateral ombros', 'machine raise',
  ])('"%s" acha "Elevação Lateral na Máquina"', (busca) => {
    expect(matchesExerciseQuery(busca, campos({}))).toBe(true);
  });

  it('todas as palavras têm de estar presentes', () => {
    expect(matchesExerciseQuery('elevacao lateral haltere', campos({}))).toBe(false);
    expect(matchesExerciseQuery('elevacao frontal', campos({}))).toBe(false);
  });

  it('casa do começo da palavra, não do meio dela', () => {
    // "aterna" só existe dentro de "alternada": não é o que a pessoa procura.
    expect(matchesExerciseQuery('rosca ternada', campos({ name: 'Rosca Alternada', nameVariations: [] }))).toBe(false);
  });

  it('não junta o nome de uma variação com o de outra', () => {
    const supino = campos({ name: 'Supino Reto', nameVariations: ['Bench Press', 'Flat Press Close'], groupMuscles: ['Peito'], equipment: 'Barra' });
    expect(matchesExerciseQuery('bench close', supino)).toBe(false);
  });

  it('só preposições: vale o texto como foi digitado', () => {
    expect(matchesExerciseQuery('na', campos({}))).toBe(true);
    expect(matchesExerciseQuery('com', campos({}))).toBe(false);
  });
});

describe('primeiroOsExatos', () => {
  const nomes = ['Supino na Maquina Reto', 'Crucifixo', 'Supino Reto', 'Supino Reto com Haltere'].map((name) => ({ name }));

  it('põe antes quem tem a frase digitada no nome, e mantém a ordem do resto', () => {
    expect(primeiroOsExatos('supino reto', nomes, ({ name }) => name).map(({ name }) => name))
      .toEqual(['Supino Reto', 'Supino Reto com Haltere', 'Supino na Maquina Reto', 'Crucifixo']);
  });

  it('sem busca, não muda nada', () => {
    expect(primeiroOsExatos('  ', nomes, ({ name }) => name)).toEqual(nomes);
  });
});
