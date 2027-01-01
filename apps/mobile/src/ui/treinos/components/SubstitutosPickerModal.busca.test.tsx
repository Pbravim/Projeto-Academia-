import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';

import { SubstitutosPickerModal } from './SubstitutosPickerModal';

/** Busca por sinônimo e sem acento, como no catálogo. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  Modal: host('Modal'),
  ScrollView: host('ScrollView'),
  TextInput: host('TextInput'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('expo-image', () => ({ Image: host('Image') }));

vi.mock('../../shared/exerciseMedia', () => ({
  resolveThumbSource: vi.fn(() => null),
  resolveThumbSourceOrPlaceholder: vi.fn(() => ({ uri: 'placeholder' })),
  resolveFullMediaSource: vi.fn(() => null),
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return {
    ThemeContext: react.createContext(colors),
    useTheme: () => colors,
  };
});

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
}));

async function render(props: Parameters<typeof SubstitutosPickerModal>[0]): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(SubstitutosPickerModal, props));
  });
  return renderer;
}

const campos = { groupMuscles: ['Posterior'], equipment: 'Maquina', primaryEquipment: null, secondaryEquipment: null, category: 'Isolado' };
const mesa = { ...campos, id: 'ex-2', name: 'Mesa Flexora', nameVariations: ['Lying Leg Curl'] } as unknown as ExercisePrimitives;
const supino = { ...campos, id: 'ex-3', name: 'Supino', groupMuscles: ['Peito'], equipment: 'Barra', nameVariations: [] } as unknown as ExercisePrimitives;

describe('SubstitutosPickerModal — busca', () => {
  it.each(['lying leg', 'Máquina', 'FLEXORA'])('"%s" acha a Mesa Flexora', async (termo) => {
    const renderer = await render({
      visible: true, excludeExercicioId: 'ex-1', currentAlternativaIds: new Set(), allExercises: [mesa, supino],
      onAdd: vi.fn(async () => {}), onClose: vi.fn(),
    });
    await act(async () => {
      (renderer.root.findByType('TextInput').props as { onChangeText: (v: string) => void }).onChangeText(termo);
    });
    const grupos = renderer.root.findAllByType('Text').map((n) => n.props.children as unknown);
    expect(grupos).toContain('Posterior');
    expect(grupos).not.toContain('Peito');
    expect(grupos).not.toContain('treinos.substitutos.nenhumEncontrado');
  });
});
