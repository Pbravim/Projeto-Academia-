// #117 e #120: nomes usados na academia precisam achar a variação certa do catálogo,
// tanto na busca (substring) quanto na importação de treinos (nome exato ou variação).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { matchesExerciseQuery } from '../../../domain/exercises/matchesExerciseQuery';
import { normalizeText } from '../../../shared/utils/normalizeText';

interface Seed {
  id: string; name: string; name_variations: string[]; group_muscles: string[]; equipment: string | null;
  primary_equipment: string | null; secondary_equipment: string | null; execution_type: string;
}

const pasta = __dirname;
const catalogo: Seed[] = readdirSync(pasta)
  .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .flatMap((f) => (JSON.parse(readFileSync(join(pasta, f), 'utf8')) as { exercises: Seed[] }).exercises);

const campos = (s: Seed) => ({
  name: s.name, nameVariations: s.name_variations, groupMuscles: s.group_muscles, equipment: s.equipment,
  primaryEquipment: s.primary_equipment, secondaryEquipment: s.secondary_equipment,
});
const busca = (q: string) => catalogo.filter((s) => matchesExerciseQuery(q, campos(s))).map((s) => s.id);
const importacao = (nome: string) => {
  const alvo = normalizeText(nome);
  return catalogo.filter((s) => normalizeText(s.name) === alvo
    || s.name_variations.some((v) => normalizeText(v) === alvo)).map((s) => s.id);
};

describe('#117: crucifixo inverso no fly e tríceps testa na polia', () => {
  it.each(['Crucifixo inverso no fly', 'Crucifixo invertido no fly'])('"%s" é o Voador Invertido', (nome) => {
    expect(importacao(nome)).toEqual(['gif-ex-067']);
    expect(busca(nome)).toEqual(['gif-ex-067']);
  });

  it('"Tríceps testa na polia" é uma execução bilateral própria, distinta da unilateral', () => {
    const [id] = importacao('Tríceps testa na polia');
    expect(importacao('Tríceps testa na polia')).toHaveLength(1);
    expect(id).not.toBe('gif-ex-092');
    const registro = catalogo.find((s) => s.id === id)!;
    expect(registro.execution_type).toBe('Bilateral');
    expect(registro.primary_equipment).toBe('Cable');
    expect(busca('Tríceps testa na polia')).toContain(id);
    expect(importacao('Triceps Testa Unilateral')).toEqual(['gif-ex-092']);
  });
});

describe('#120: remada horizontal articulada com apoio de peito', () => {
  it.each(['Remada horizontal articulada', 'Remada articulada com apoio de peito', 'Remada articulada peito apoiado'])(
    '"%s" é a Remada na Máquina, e não a remada baixa', (nome) => {
      expect(importacao(nome)).toEqual(['gif-ex-044']);
      expect(busca(nome)).toEqual(['gif-ex-044']);
    },
  );
});
