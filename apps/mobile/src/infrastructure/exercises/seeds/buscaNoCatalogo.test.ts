// A busca contra o catálogo de verdade: o que aparece enquanto a pessoa digita, e em que ordem.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { matchesExerciseQuery, primeiroOsExatos } from '../../../domain/exercises/matchesExerciseQuery';
import { casarExercicios } from '../../../domain/treinos/treino-json/casarExercicios';

interface Seed {
  id: string; name: string; name_variations: string[]; group_muscles: string[]; equipment: string | null;
  primary_equipment: string | null; secondary_equipment: string | null;
}

const catalogo = readdirSync(__dirname)
  .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .flatMap((f) => (JSON.parse(readFileSync(join(__dirname, f), 'utf8')) as { exercises: Seed[] }).exercises)
  .map((s) => Exercise.create({
    id: s.id, name: s.name, groupMuscles: s.group_muscles, createdAt: new Date(0), nameVariations: s.name_variations,
    equipment: s.equipment, primaryEquipment: s.primary_equipment, secondaryEquipment: s.secondary_equipment,
  }).toPrimitives());

const busca = (q: string) => primeiroOsExatos(q, catalogo.filter((ex) => matchesExerciseQuery(q, ex)), (ex) => ex);
const nomes = (q: string) => busca(q).map(({ normalizedName }) => normalizedName);
/** Como a busca era antes de aceitar palavras soltas: a frase inteira no nome ou numa variação. */
const comAFrase = (q: string) => catalogo.filter((ex) => [ex.name, ...ex.nameVariations].some((n) => n.toLowerCase().includes(q)));

describe('busca no catálogo real', () => {
  it('"elevacao lateral maquina" acha a Elevação Lateral na Máquina', () => {
    expect(nomes('elevacao lateral maquina')).toContain('elevacao lateral na maquina');
  });

  it('a letra que começa a palavra seguinte não abre a lista: "remada c" traz remadas com essa letra no nome', () => {
    const frase = comAFrase('remada c');
    expect(frase.length).toBeGreaterThan(0);
    expect(busca('remada c').slice(0, frase.length).map(({ id }) => id).sort()).toEqual(frase.map(({ id }) => id).sort());
    for (const ex of busca('remada c')) {
      expect([ex.name, ...ex.nameVariations].some((n) => /\bremada/i.test(n) && /\bc/i.test(n)), ex.name).toBe(true);
    }
    expect(busca('remada c').length).toBeLessThan(31);
  });

  it('"barra para", a caminho de "barra paralela", não vira "barra": a última palavra vale mesmo sendo preposição', () => {
    for (const ex of busca('barra para')) {
      expect([ex.name, ...ex.nameVariations, ...ex.groupMuscles, ex.equipment, ex.primaryEquipment, ex.secondaryEquipment].join(' ')).toMatch(/\bpara/i);
    }
    expect(busca('barra para').length).toBeLessThan(10);
    expect(busca('barra para').length).toBeGreaterThan(0);
  });

  it('digitar mais nunca esconde o exercício procurado', () => {
    const alvo = 'elevacao lateral na maquina';
    for (let fim = 'elevacao'.length; fim <= alvo.length; fim += 1) expect(nomes(alvo.slice(0, fim)), alvo.slice(0, fim)).toContain(alvo);
  });

  it('importação: o que tem a frase da ficha no nome não sai dos 10 sugeridos', () => {
    const [{ candidatos }] = casarExercicios([{ nome: 'Press de Peito', metodo: 'normal' }], catalogo);
    const comFrase = comAFrase('press de peito').map(({ normalizedName }) => normalizedName);
    expect(comFrase).toContain('press de peito no cabo em pe');
    expect(candidatos.map(({ normalizedName }) => normalizedName)).toEqual(expect.arrayContaining(comFrase.slice(0, 10)));
    expect(candidatos.length).toBeLessThanOrEqual(10);
  });

  it('a cada tecla, só o que foi digitado é normalizado de novo, não o catálogo', () => {
    busca('remada');
    const normalizar = vi.spyOn(String.prototype, 'normalize');
    try {
      busca('remada ba');
      expect(normalizar.mock.calls.length).toBeLessThan(5);
    } finally {
      normalizar.mockRestore();
    }
  });
});
