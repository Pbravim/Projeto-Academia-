import { describe, expect, it } from 'vitest';

import { muscleGroupLabel, muscleGroupsLabel } from './muscleGroupLabel';

describe('muscleGroupLabel', () => {
  it.each([
    ['Biceps', 'Bíceps'],
    ['Triceps', 'Tríceps'],
    ['Quadriceps', 'Quadríceps'],
    ['Gluteos', 'Glúteos'],
    ['Abdomen', 'Abdômen'],
    ['Trapezio', 'Trapézio'],
    ['Antebraco', 'Antebraço'],
    ['Reabilitacao', 'Reabilitação'],
  ])('exibe %s com acento em pt-BR: %s', (guardado, exibido) => {
    expect(muscleGroupLabel(guardado, 'pt-BR')).toBe(exibido);
  });

  it('usa pt-BR quando o idioma não é informado', () => {
    expect(muscleGroupLabel('Gluteos')).toBe('Glúteos');
  });

  it('traduz para en-US', () => {
    expect(muscleGroupLabel('Peito', 'en-US')).toBe('Chest');
  });

  it('mantém como foi digitado o grupo criado pelo usuário', () => {
    expect(muscleGroupLabel('Manguito', 'pt-BR')).toBe('Manguito');
  });

  it('junta vários grupos com vírgula', () => {
    expect(muscleGroupsLabel(['Peito', 'Triceps', 'Ombros'], 'pt-BR')).toBe('Peito, Tríceps, Ombros');
  });
});
