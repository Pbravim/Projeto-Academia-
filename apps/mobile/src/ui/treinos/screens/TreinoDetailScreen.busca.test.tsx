import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { TreinoDetailControllerState } from '../hooks/useTreinoDetailController';

import { TreinoDetailScreen } from './TreinoDetailScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode)
);

const backState = vi.hoisted(() => ({ cb: null as null | (() => boolean) }));

vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_event: string, cb: () => boolean) => {
      backState.cb = cb;
      return { remove: vi.fn() };
    },
  },
  KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Modal: (props: Record<string, unknown>) => (props.visible ? createElement('View', {}, props.children as ReactNode) : null),
  Platform: { OS: 'ios' },
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props, props.children as ReactNode),
  ScrollView: host('ScrollView'),
  Text: host('Text'),
  TextInput: (props: Record<string, unknown>) => createElement('TextInput', props),
  View: host('View'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({
  ExerciseMediaViewer: (props: Record<string, unknown>) => createElement('View', { testID: 'media', ...props }),
}));

vi.mock('../../shared/components/ConfirmDialog', () => ({
  ConfirmDialog: (props: Record<string, unknown>) => createElement('View', { testID: 'confirm', ...props }),
}));

vi.mock('../components/ExercicioCardTreino', () => ({
  ExercicioCardTreino: (props: { item: { treinoExercicioId: string } }) =>
    createElement('View', { testID: `card-${props.item.treinoExercicioId}`, ...props }),
}));

vi.mock('../components/ExercisePickerGroup', () => ({
  ExercisePickerGroup: (props: { group: string }) =>
    createElement('View', { testID: `picker-${props.group}`, ...props }),
}));

vi.mock('../components/SubstitutosPickerModal', () => ({
  SubstitutosPickerModal: (props: Record<string, unknown>) => createElement('View', { testID: 'substitutos', ...props }),
}));

vi.mock('../components/ExportarTreinoButton', () => ({
  ExportarTreinoButton: (props: { isExporting: boolean; onPress: () => void }) =>
    createElement(
      'Pressable',
      { testID: 'exportar-btn', disabled: props.isExporting, onPress: props.onPress },
      createElement('Text', {}, props.isExporting ? 'exportando' : 'exportar')
    ),
}));

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(el); });
  return renderer;
}

function byTestID(renderer: ReactTestRenderer, testID: string) {
  const found = renderer.root.findAll((n) => n.props.testID === testID);
  return found[0];
}

function textInputs(renderer: ReactTestRenderer) {
  return renderer.root.findAll((n) => n.type === 'TextInput');
}

function ex(id: string, name: string, groups: string[] = ['Peito'], extras: Partial<ExercisePrimitives> = {}): ExercisePrimitives {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    groupMuscles: groups,
    category: 'Categoria',
    equipment: null,
    loadUnit: 'kg',
    isCustom: false,
    createdAt: 'x',
    updatedAt: 'x',
    mediaOnline: null,
    mediaLocal: null,
    musculoAlvo: [],
    movementPattern: null,
    stabilizers: [],
    executionType: null,
    nameVariations: [],
    primaryEquipment: null,
    secondaryEquipment: null,
    catalogVersion: 1,
    trackingType: 'reps_load',
    ...extras,
  };
}

function baseProps(overrides: Partial<TreinoDetailControllerState> = {}): TreinoDetailControllerState {
  return {
    treino: { id: 't1', name: 'Peito', objetivo: null, createdAt: 'x', updatedAt: 'x' },
    treinoExercicios: [],
    availableExercises: [],
    exercisesById: new Map(),
    errorMessage: null,
    feedbackMessage: null,
    isReordering: false,
    onAddExercicio: vi.fn(),
    onAddMultiplosExercicios: vi.fn(),
    onRemoveExercicio: vi.fn(),
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onMoveUpInGroup: vi.fn(),
    onMoveDownInGroup: vi.fn(),
    onUpdateRecomendacoes: vi.fn(),
    onUpdateMetodoGrupo: vi.fn(),
    onUpdateNome: vi.fn(),
    onUpdateObjetivo: vi.fn(),
    alternativasByExercicioId: new Map(),
    onAddAlternativa: vi.fn(),
    onRemoveAlternativa: vi.fn(),
    getSessaoAtiva: vi.fn().mockResolvedValue(null),
    cancelarSessao: vi.fn(),
    isExporting: false,
    onExportar: vi.fn(),
    onBack: vi.fn(),
    onGoToSessao: vi.fn(),
    ...overrides,
  };
}

describe('TreinoDetailScreen — busca ao adicionar exercício', () => {
  it.each(['lying leg curl', 'leg curl', 'Máquina', 'mesa flexóra'])('"%s" acha a Mesa Flexora', async (termo) => {
    const availableExercises = [
      ex('e1', 'Mesa Flexora', ['Posterior'], { equipment: 'Maquina', nameVariations: ['Leg Curl', 'Lying Leg Curl'] }),
      ex('e2', 'Supino Reto', ['Peito']),
    ];
    const renderer = await render(createElement(TreinoDetailScreen, baseProps({ availableExercises })));
    expect(byTestID(renderer, 'picker-Peito')).toBeDefined();

    const campo = textInputs(renderer).at(-1)!;
    await act(async () => { campo.props.onChangeText(termo); });

    expect(byTestID(renderer, 'picker-Posterior')).toBeDefined();
    expect(byTestID(renderer, 'picker-Peito')).toBeUndefined();
  });
});
