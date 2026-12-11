import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';

import { EscolherExercicioModal } from './EscolherExercicioModal';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode)
);
const midia = vi.hoisted(() => ({
  thumb: vi.fn((mediaLocal: string | null | undefined, id?: string) => (mediaLocal ? { uri: `thumb:${id}` } : 'placeholder')),
}));

vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSourceOrPlaceholder: midia.thumb }));
vi.mock('react-native', () => ({
  Modal: (props: Record<string, unknown>) => (props.visible ? createElement('View', {}, props.children as ReactNode) : null),
  Pressable: host('Pressable'),
  ScrollView: host('ScrollView'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  View: host('View'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

vi.mock('../../exercises/components/ExerciseFormFields', () => ({
  Field: (props: { value: string; onChangeText: (v: string) => void }) =>
    createElement('TextInput', { testID: 'field-nome', value: props.value, onChangeText: props.onChangeText }),
  MultiChipPicker: (props: { value: string; onChange: (v: string) => void }) =>
    createElement('TextInput', { testID: 'field-grupos', value: props.value, onChangeText: props.onChange }),
  ChipPicker: (props: { value: string; onChange: (v: string) => void }) =>
    createElement('TextInput', { testID: 'field-categoria', value: props.value, onChangeText: props.onChange }),
}));

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(el); });
  return renderer;
}

function makeExercise(id: string, name: string, overrides: Partial<ExercisePrimitives> = {}): ExercisePrimitives {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    groupMuscles: ['Peito'],
    category: 'Composto',
    equipment: null,
    loadUnit: 'kg',
    isCustom: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    mediaOnline: null,
    mediaLocal: null,
    musculoAlvo: [],
    movementPattern: null,
    stabilizers: [],
    executionType: null,
    nameVariations: [],
    primaryEquipment: null,
    secondaryEquipment: null,
    catalogVersion: 0,
    trackingType: 'reps_load',
    ...overrides,
  };
}

// #119: miniatura ao lado de cada exercício do seletor, nas sugestões e na busca.
describe('EscolherExercicioModal — miniaturas (#119)', () => {
  const comMidia = makeExercise('e1', 'Supino Reto', { mediaLocal: 'supino.gif' });
  const semMidia = makeExercise('e2', 'Supino Inclinado');
  const props = {
    visible: true, nomeSugerido: 'Supino', candidatos: [comMidia, semMidia], catalogo: [comMidia, semMidia],
    onSelect: vi.fn(), onCriarCustom: vi.fn(), onClose: vi.fn(),
  };
  const imagens = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Image').map((n) => n.props.source);

  it('mostra a miniatura nas sugestões e o placeholder para quem não tem mídia', async () => {
    const r = await render(createElement(EscolherExercicioModal, props));
    expect(imagens(r)).toEqual([{ uri: 'thumb:e1' }, 'placeholder']);
    expect(midia.thumb).toHaveBeenCalledWith('supino.gif', 'e1');
  });

  it('mantém as miniaturas nos resultados da busca e o item sem mídia selecionável', async () => {
    const r = await render(createElement(EscolherExercicioModal, props));
    const busca = r.root.findAll((n) => n.type === 'TextInput')[0];
    await act(async () => { busca.props.onChangeText('inclinado'); });
    expect(imagens(r)).toEqual(['placeholder']);
    const item = r.root.findAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Supino Inclinado')[0];
    await act(async () => { item.props.onPress(); });
    expect(props.onSelect).toHaveBeenCalledWith('e2');
  });
});
