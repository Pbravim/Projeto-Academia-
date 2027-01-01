// Nomes que as pessoas procuram e variantes (unilateral, articulada, Smith, polia) como exercícios próprios.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { matchesExerciseQuery } from '../../../domain/exercises/matchesExerciseQuery';
import { normalizeText } from '../../../shared/utils/normalizeText';
import type { SeedExerciseEntry } from '../ExerciseSeedLoader';

const pasta = __dirname;
const catalogo = readdirSync(pasta)
  .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .flatMap((f) => (JSON.parse(readFileSync(join(pasta, f), 'utf8')) as { exercises: SeedExerciseEntry[] }).exercises);
const porId = new Map(catalogo.map((e) => [e.id, e]));

const busca = (q: string) => catalogo.filter((e) => matchesExerciseQuery(q, {
  name: e.name, nameVariations: e.name_variations, groupMuscles: e.group_muscles, equipment: e.equipment,
  primaryEquipment: e.primary_equipment, secondaryEquipment: e.secondary_equipment,
})).map((e) => e.id);
/** Mesmo critério da importação de treino: nome ou sinônimo exato. */
const exatos = (nome: string) => catalogo
  .filter((e) => [e.name, ...e.name_variations].some((n) => normalizeText(n) === normalizeText(nome)))
  .map((e) => e.id);

const RENOMEADOS: [string, string, string][] = [
  ['seed-ex-038', 'Leg Curl', 'Mesa Flexora'],
  ['gif-ex-074', 'Elevacao Bilateral na Maquina', 'Elevacao Lateral na Maquina'],
  ['gif-ex-077', 'Elevacao Unilateral no Cross', 'Elevacao Lateral Unilateral na Polia'],
  ['gif-ex-082', 'Rosca Alternada Biarticular', 'Rosca na Maquina'],
  ['gif-ex-067', 'Voador Invertido', 'Crucifixo Inverso na Maquina'],
  ['gif-ex-069', 'Desenvolvimento com Rotacao', 'Desenvolvimento Arnold'],
];

const NOVOS: [string, string, string, string, string][] = [
  ['seed-ex-412', 'Leg Press Horizontal', 'Horizontal Leg Press', 'Leg Press', 'Bilateral'],
  ['seed-ex-413', 'Leg Press 45 Unilateral', 'Single-Leg Press', 'Leg Press', 'Unilateral'],
  ['seed-ex-414', 'Cadeira Extensora Unilateral', 'Single-Leg Extension', 'Selectorized Machine', 'Unilateral'],
  ['seed-ex-415', 'Cadeira Flexora Unilateral', 'Single-Leg Seated Leg Curl', 'Selectorized Machine', 'Unilateral'],
  ['seed-ex-416', 'Mesa Flexora Unilateral', 'Single-Leg Lying Leg Curl', 'Selectorized Machine', 'Unilateral'],
  ['seed-ex-417', 'Remada Articulada Unilateral', 'Iso-Lateral Row', 'Plate-Loaded Machine', 'Unilateral'],
  ['seed-ex-418', 'Puxada Articulada Unilateral', 'Iso-Lateral Pulldown', 'Plate-Loaded Machine', 'Unilateral'],
  ['seed-ex-419', 'Supino Reto Articulado', 'Plate-Loaded Chest Press', 'Plate-Loaded Machine', 'Bilateral'],
  ['seed-ex-420', 'Supino Inclinado Articulado', 'Plate-Loaded Incline Chest Press', 'Plate-Loaded Machine', 'Bilateral'],
  ['seed-ex-421', 'Elevacao Pelvica na Maquina', 'Machine Hip Thrust', 'Plate-Loaded Machine', 'Bilateral'],
  ['seed-ex-422', 'Abducao de Quadril na Polia', 'Cable Hip Abduction', 'Cable', 'Unilateral'],
  ['seed-ex-423', 'Agachamento Bulgaro no Smith', 'Smith Machine Bulgarian Split Squat', 'Smith Machine', 'Unilateral'],
];

describe('exercícios renomeados', () => {
  it.each(RENOMEADOS)('%s: "%s" passa a se chamar "%s" e o nome antigo segue como sinônimo', (id, antigo, novo) => {
    expect(porId.get(id)?.name).toBe(novo);
    expect(exatos(novo)).toEqual([id]);
    expect(exatos(antigo)).toEqual([id]);
    expect(busca(antigo)).toContain(id);
  });

  it.each(['Terra Romeno', 'Romanian Deadlift', 'RDL'])('"%s" acha o Stiff com Barra', (nome) => {
    expect(porId.get('seed-ex-039')?.name).toBe('Stiff com Barra');
    expect(exatos(nome)).toEqual(['seed-ex-039']);
  });
});

describe('variantes novas', () => {
  it.each(NOVOS)('%s: "%s" existe uma única vez, também por "%s"', (id, nome, ingles, equipamento, execucao) => {
    const registro = porId.get(id);
    expect(registro).toMatchObject({ name: nome, primary_equipment: equipamento, execution_type: execucao });
    expect(exatos(nome)).toEqual([id]);
    expect(exatos(ingles)).toEqual([id]);
  });

  it.each(NOVOS)('%s (%s): cada alternativa equivalente aponta de volta', (id) => {
    const equivalentes = porId.get(id)?.equivalent_alternatives ?? [];
    expect(equivalentes.length).toBeGreaterThan(0);
    for (const alvo of equivalentes) expect(porId.get(alvo)?.equivalent_alternatives).toContain(id);
  });

  it('nenhum sinônimo das variantes novas pertence também a outro exercício', () => {
    for (const [id] of NOVOS) {
      for (const sinonimo of porId.get(id)?.name_variations ?? []) expect([sinonimo, exatos(sinonimo)]).toEqual([sinonimo, [id]]);
    }
  });

  it('sinônimos que confundiam máquina de pino com articulada mudaram de dono', () => {
    expect(exatos('Hammer Strength Chest Press')).toEqual(['seed-ex-419']);
    expect(exatos('Incline Hammer Strength Press')).toEqual(['seed-ex-420']);
  });
});
