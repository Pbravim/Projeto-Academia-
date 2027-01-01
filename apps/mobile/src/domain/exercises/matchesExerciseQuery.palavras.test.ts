import { describe, expect, it } from 'vitest';

import { type ExerciseQueryFields, gruposComExatosPrimeiro, matchesExerciseQuery, primeiroOsExatos } from './matchesExerciseQuery';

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
    // "ternada" só existe dentro de "alternada": não é o que a pessoa procura.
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

  it('a última palavra ainda está sendo digitada: preposição nela conta, no meio não', () => {
    const barra = campos({ name: 'Mergulho na Barra Paralela', nameVariations: [], groupMuscles: ['Peito'] });
    expect(matchesExerciseQuery('barra para', campos({ name: 'Supino com Barra', nameVariations: [] }))).toBe(false);
    expect(matchesExerciseQuery('mergulho para', barra)).toBe(true);
    expect(matchesExerciseQuery('elevacao para maquina', campos({}))).toBe(true);
  });

  it('uma letra solta no fim só vale no nome, não no grupo nem no equipamento', () => {
    expect(matchesExerciseQuery('elevacao o', campos({}))).toBe(false); // "Ombros" é o grupo
    expect(matchesExerciseQuery('elevacao m', campos({}))).toBe(true);
  });
});

const item = (name: string, nameVariations: string[] = []) => ({ name, nameVariations });
const nomesDe = (itens: { name: string }[]) => itens.map(({ name }) => name);

describe('primeiroOsExatos', () => {
  const itens = [item('Supino na Maquina Reto'), item('Crucifixo'), item('Supino Reto'), item('Press', ['Supino Reto Fechado'])];

  it('põe antes quem tem a frase digitada no nome ou numa variação, e mantém a ordem do resto', () => {
    expect(nomesDe(primeiroOsExatos('supino reto', itens, (x) => x))).toEqual(['Supino Reto', 'Press', 'Supino na Maquina Reto', 'Crucifixo']);
  });

  it('sem busca, não muda nada', () => {
    expect(primeiroOsExatos('  ', itens, (x) => x)).toEqual(itens);
  });
});

describe('gruposComExatosPrimeiro', () => {
  const grupos = [
    { grupo: 'Peito', itens: [item('Supino na Maquina Reto')] },
    { grupo: 'Triceps', itens: [item('Supino com Pegada Reto'), item('Supino Reto')] },
  ];

  it('sobe o exato dentro do grupo, e o grupo que o tem', () => {
    const saida = gruposComExatosPrimeiro('supino reto', grupos, 'itens', (x) => x);
    expect(saida.map(({ grupo }) => grupo)).toEqual(['Triceps', 'Peito']);
    expect(nomesDe(saida[0].itens)).toEqual(['Supino Reto', 'Supino com Pegada Reto']);
  });

  it('sem busca, não muda nada', () => {
    expect(gruposComExatosPrimeiro('', grupos, 'itens', (x) => x)).toEqual(grupos);
  });
});
