import { describe, expect, it } from 'vitest';

import { type FichaRecebida, resumoDaFicha } from './fichaRecebida';
import { prescricaoText } from './prescricaoText';

const ficha: FichaRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Rafa' }, nome: 'Treino A', versao: 1,
  publicadaEm: '2027-01-05T15:00:00Z',
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }],
};

describe('resumo da ficha: grupos além do limite (#309)', () => {
  it.each([
    ['pt-BR', ['Peito', 'Triceps', 'Ombros', 'Costas'], 'Peito, Tríceps, Ombros +1 · 1 exercício'],
    ['en-US', ['Peito', 'Triceps', 'Ombros', 'Costas', 'Biceps'], 'Chest, Triceps, Shoulders +2 · 1 exercise'],
    ['pt-BR', ['Peito', 'Triceps', 'Ombros'], 'Peito, Tríceps, Ombros · 1 exercício'],
  ] as const)('%s com %j', (locale, grupos, esperado) => {
    expect(resumoDaFicha(ficha, [...grupos], locale, prescricaoText[locale])).toBe(esperado);
  });
});
