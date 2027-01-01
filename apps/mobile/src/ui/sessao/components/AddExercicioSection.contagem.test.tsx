import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';

import { AddExercicioSection } from './AddExercicioSection';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

const ex = (name: string, groupMuscles: string[]) => ({
  id: name, name, groupMuscles, category: null, equipment: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null,
  mediaLocal: null, mediaOnline: null,
}) as unknown as ExercisePrimitives;

it('o número de cada grupo é o do catálogo; na busca o exercício não se repete', async () => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <AddExercicioSection availableExercises={[ex('Rosca', ['Biceps']), ex('Remada', ['Costas', 'Biceps'])]} onAdd={vi.fn()} />,
    );
  });
  const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
  expect(textos().slice(0, 6)).toEqual(['Costas', '1', '▼', 'Bíceps', '2', '▼']);

  await act(async () => { r.root.find((n) => (n.type as unknown) === 'TextInput').props.onChangeText('remada'); });
  expect(textos().filter((texto) => texto === 'Remada')).toHaveLength(1);
});
