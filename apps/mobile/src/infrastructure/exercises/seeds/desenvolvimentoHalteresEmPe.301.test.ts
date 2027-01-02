// #301: o desenvolvimento com halteres em pé é um exercício próprio, ligado ao sentado e ao militar com barra.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { matchesExerciseQuery, primeiroOsExatos } from '../../../domain/exercises/matchesExerciseQuery';
import { normalizeText } from '../../../shared/utils/normalizeText';
import { metadataLabel } from '../../../ui/exercises/exerciseMetadataLabels';
import { exerciseNameLabel } from '../../../ui/exercises/exerciseNameLabel';
import type { SeedExerciseEntry } from '../ExerciseSeedLoader';

const EM_PE = 'seed-ex-424';
const SENTADO = 'seed-ex-016';
const MILITAR = 'seed-ex-015';

const catalogo = readdirSync(__dirname)
  .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .flatMap((f) => (JSON.parse(readFileSync(join(__dirname, f), 'utf8')) as { exercises: SeedExerciseEntry[] }).exercises);
const registro = (id: string): SeedExerciseEntry => {
  const achados = catalogo.filter((e) => e.id === id);
  expect(achados).toHaveLength(1);
  return achados[0];
};
/** Mesmo critério da importação de treino: nome ou sinônimo exato. */
const exatos = (nome: string) => catalogo
  .filter((e) => [e.name, ...e.name_variations].some((n) => normalizeText(n) === normalizeText(nome)))
  .map((e) => e.id);
/** O que a tela mostra, na ordem dela. */
const busca = (q: string) => primeiroOsExatos(q, catalogo.filter((e) => matchesExerciseQuery(q, {
  name: e.name, nameVariations: e.name_variations, groupMuscles: e.group_muscles, equipment: e.equipment,
  primaryEquipment: e.primary_equipment, secondaryEquipment: e.secondary_equipment,
})), (e) => ({ name: e.name, nameVariations: e.name_variations })).map((e) => e.id);

describe('Desenvolvimento com Halteres em Pé (#301)', () => {
  it('tem os campos do sentado, sem banco e com core e glúteos entre os estabilizadores', () => {
    const emPe = registro(EM_PE);
    const sentado = registro(SENTADO);

    expect(exerciseNameLabel(emPe.name)).toBe('Desenvolvimento com Halteres em Pé');
    for (const campo of ['group_muscles', 'category', 'equipment', 'primary_equipment', 'movement_pattern', 'musculo_alvo', 'execution_type'] as const) {
      expect(emPe[campo], campo).toEqual(sentado[campo]);
    }
    expect(emPe.secondary_equipment).toBeNull();
    expect(emPe.stabilizers).toEqual([...sentado.stabilizers, 'core', 'gluteos']);
    expect(emPe.tracking_type ?? 'reps_load').toBe('reps_load');
  });

  it.each([
    ['category', 'Composto', 'Compound'],
    ['equipment', 'Haltere', 'Dumbbell'],
    ['primary_equipment', 'Haltere', 'Dumbbell'],
    ['movement_pattern', 'Empurrar vertical', 'Vertical push'],
    ['execution_type', 'Bilateral', 'Bilateral'],
  ] as const)('%s aparece como "%s" em pt-BR e "%s" em en-US', (campo, pt, en) => {
    const rotulo = ({ primary_equipment: 'primaryEquipment', movement_pattern: 'movementPattern', execution_type: 'executionType' } as const);
    const chave = campo in rotulo ? rotulo[campo as keyof typeof rotulo] : campo as 'category' | 'equipment';
    const valor = registro(EM_PE)[campo] ?? '';
    expect([metadataLabel(chave, valor, 'pt-BR'), metadataLabel(chave, valor, 'en-US')]).toEqual([pt, en]);
  });

  it.each(['Desenvolvimento com Halteres em Pé', 'Standing Dumbbell Shoulder Press'])('"%s" é só ele, e a busca o traz primeiro', (nome) => {
    expect(exatos(nome)).toEqual([EM_PE]);
    expect(busca(nome)[0]).toBe(EM_PE);
  });

  it('nenhum sinônimo dele pertence também a outro exercício, e o sentado segue com os seus', () => {
    for (const sinonimo of registro(EM_PE).name_variations) expect([sinonimo, exatos(sinonimo)]).toEqual([sinonimo, [EM_PE]]);
    expect(exatos('Desenvolvimento Sentado com Halteres')).toEqual([SENTADO]);
    expect(exatos('Dumbbell Shoulder Press')).toEqual([SENTADO]);
  });

  it('é equivalente do sentado e do militar com barra, nos dois sentidos, e toda relação aponta para ID existente', () => {
    const { equivalent_alternatives: equivalentes, muscle_group_alternatives: doGrupo } = registro(EM_PE);

    expect([...equivalentes].sort()).toEqual([MILITAR, SENTADO]);
    for (const id of equivalentes) expect(registro(id).equivalent_alternatives).toContain(EM_PE);
    expect(doGrupo.length).toBeGreaterThan(0);
    for (const id of [...equivalentes, ...doGrupo]) expect(registro(id).id).toBe(id);
  });
});
