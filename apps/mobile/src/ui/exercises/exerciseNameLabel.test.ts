import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeText } from '../../shared/utils/normalizeText';

import { exerciseNameLabel } from './exerciseNameLabel';

describe('exerciseNameLabel', () => {
  it.each([
    ['Panturrilha em Pe', 'Panturrilha em Pé'],
    ['Flexora em Pe Unilateral', 'Flexora em Pé Unilateral'],
    ['Abdominal na Maquina', 'Abdominal na Máquina'],
    ['Elevacao Lateral na Polia Media', 'Elevação Lateral na Polia Média'],
    ['Rosca Biceps', 'Rosca Bíceps'],
    ['Triceps Frances', 'Tríceps Francês'],
  ])('"%s" aparece como "%s"', (gravado, exibido) => {
    expect(exerciseNameLabel(gravado)).toBe(exibido);
  });

  it('mantém a caixa da palavra original', () => {
    expect(exerciseNameLabel('agachamento com os pes juntos')).toBe('agachamento com os pés juntos');
    expect(exerciseNameLabel('FLEXAO')).toBe('FLEXÃO');
  });

  it('não mexe em nome sem palavra da tabela nem em nome já acentuado', () => {
    expect(exerciseNameLabel('Leg Press 45')).toBe('Leg Press 45');
    expect(exerciseNameLabel('Supino Reto')).toBe('Supino Reto');
    expect(exerciseNameLabel('Elevação Pélvica')).toBe('Elevação Pélvica');
  });

  it('não muda a busca: o nome exibido normaliza para o mesmo texto do nome gravado, em todo o catálogo', () => {
    const pasta = join(__dirname, '../../infrastructure/exercises/seeds');
    const nomes = readdirSync(pasta)
      .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
      .flatMap((f) => (JSON.parse(readFileSync(join(pasta, f), 'utf8')) as { exercises: { name: string }[] }).exercises)
      .map((e) => e.name);
    expect(nomes.length).toBeGreaterThan(500);
    for (const nome of nomes) expect(normalizeText(exerciseNameLabel(nome))).toBe(normalizeText(nome));
  });
});
