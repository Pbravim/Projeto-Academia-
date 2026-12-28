import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';

import { AddExercicioSection } from './AddExercicioSection';

/** #169: o seletor "adicionar exercício" da sessão ganha busca por nome/grupo/equipamento. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null,
  resolveThumbSource: () => null,
  resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../../shared/theme', () => {
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

const ex = (id: string, name: string, grupo: string, extra: Partial<ExercisePrimitives> = {}) =>
  ({
    id, name, groupMuscles: [grupo], category: null, equipment: null, primaryEquipment: null,
    secondaryEquipment: null, nameVariations: [], mediaLocal: null, ...extra,
  }) as unknown as ExercisePrimitives;

const catalogo = [
  ex('1', 'Supino reto', 'Peito'),
  ex('2', 'Crucifixo', 'Peito', { equipment: 'Haltere' }),
  ex('3', 'Elevação lateral', 'Ombros', { equipment: 'Haltere' }),
];

async function montar() {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(createElement(AddExercicioSection, { availableExercises: catalogo, onAdd: async () => undefined }));
  });
  const textos = () => r.root.findAllByType('Text' as never).map((n) => String(n.props.children));
  const digitar = (texto: string) => act(async () => { r.root.findByType('TextInput' as never).props.onChangeText(texto); });
  return { textos, digitar };
}

describe('AddExercicioSection — busca', () => {
  it('sem busca mostra só os grupos fechados', async () => {
    const { textos } = await montar();
    expect(textos()).toEqual(expect.arrayContaining(['Peito', 'Ombros']));
    expect(textos()).not.toContain('Supino reto');
  });

  it('buscar por nome abre o grupo com o resultado e esconde o resto', async () => {
    const { textos, digitar } = await montar();
    await digitar('elevacao');
    expect(textos()).toContain('Elevação lateral');
    expect(textos()).not.toContain('Peito');
    expect(textos()).not.toContain('Supino reto');
  });

  it('buscar por equipamento encontra exercícios de grupos diferentes', async () => {
    const { textos, digitar } = await montar();
    await digitar('haltere');
    expect(textos()).toEqual(expect.arrayContaining(['Crucifixo', 'Elevação lateral']));
    expect(textos()).not.toContain('Supino reto');
  });

  it('uma letra só ainda não filtra', async () => {
    const { textos, digitar } = await montar();
    await digitar('s');
    expect(textos()).toEqual(expect.arrayContaining(['Peito', 'Ombros']));
    expect(textos()).not.toContain('Supino reto');
  });

  it('sem resultado avisa que nada foi encontrado', async () => {
    const { textos, digitar } = await montar();
    await digitar('zzzz');
    expect(textos()).toContain('exercises.catalog.noneFound');
  });
});
