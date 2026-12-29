import { describe, expect, it } from 'vitest';

import { muscleGroupLabel } from './muscleGroupLabel';

describe('muscleGroupLabel — vários grupos no mesmo texto', () => {
  it('acentua cada grupo de um texto já junto por vírgula', () => {
    expect(muscleGroupLabel('Quadriceps, Gluteos', 'pt-BR')).toBe('Quadríceps, Glúteos');
    expect(muscleGroupLabel('Peito, Triceps', 'pt-BR')).toBe('Peito, Tríceps');
  });

  it('aceita vírgula sem espaço e espaços sobrando', () => {
    expect(muscleGroupLabel('Costas,Biceps ', 'pt-BR')).toBe('Costas, Bíceps');
  });

  it('mantém o grupo criado pelo usuário no meio dos outros', () => {
    expect(muscleGroupLabel('Manguito, Trapezio', 'pt-BR')).toBe('Manguito, Trapézio');
  });

  it('traduz cada grupo em en-US', () => {
    expect(muscleGroupLabel('Quadriceps, Gluteos', 'en-US')).toBe('Quadriceps, Glutes');
  });
});
