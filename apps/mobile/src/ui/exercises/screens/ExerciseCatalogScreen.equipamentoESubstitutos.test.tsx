import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseCatalogControllerState, ExerciseDraft } from '../hooks/useExerciseCatalogController';

import { ExerciseCatalogScreen } from './ExerciseCatalogScreen';

/** Filtro de equipamento sem duplicatas e busca de substitutos por sinônimo e sem acento. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

interface SectionListMockProps {
  ListHeaderComponent?: ReactNode;
  sections: { key: string; section: unknown; data: unknown[] }[];
  renderItem: (info: { item: unknown; index: number; section: { data: unknown[] } }) => ReactNode;
  renderSectionHeader?: (info: { section: unknown }) => ReactNode;
}

function SectionListMock(props: SectionListMockProps) {
  return createElement(
    'View',
    {},
    props.ListHeaderComponent ?? null,
    props.sections.map((section) =>
      createElement(
        'View',
        { key: section.key },
        props.renderSectionHeader ? props.renderSectionHeader({ section }) : null,
        (section.data as unknown[]).map((item, index) =>
          createElement(
            'View',
            { key: index },
            props.renderItem({ item, index, section: section as unknown as { data: unknown[] } })
          )
        )
      )
    )
  );
}

vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'),
  Pressable: host('Pressable'),
  ScrollView: host('ScrollView'),
  SectionList: SectionListMock,
  Text: host('Text'),
  TextInput: host('TextInput'),
  View: host('View'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));

vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string) => key,
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return {
    ThemeContext: react.createContext(colors),
    useTheme: () => colors,
  };
});

vi.mock('../components/ExerciseFormFields', () => ({
  CATEGORIES: ['Composto'],
  EQUIPMENTS: ['Barra'],
  EXECUTION_TYPES: ['Unilateral'],
  MOVEMENT_PATTERNS: ['Horizontal Push'],
  PRIMARY_EQUIPMENTS: ['Rack'],
  ChipPicker: () => null,
  Field: () => null,
  MediaFields: () => null,
  MultiChipPicker: () => null,
}));

vi.mock('../components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));

vi.mock('../components/ExerciseSection', () => ({
  ExerciseCardRow: (props: { card: { title: string } }) => createElement('Text', {}, props.card.title),
  ExerciseSectionHeader: (props: { groupMuscle: string }) => createElement('Text', {}, props.groupMuscle),
}));

vi.mock('../exerciseMetadataLabels', () => ({ metadataLabel: (_field: string, value: string) => value }));

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(el);
  });
  return renderer;
}

const initialDraft: ExerciseDraft = {
  name: '',
  groupMuscle: '',
  category: '',
  equipment: '',
  mediaOnline: '',
  mediaLocal: null,
  musculoAlvo: '',
  movementPattern: '',
  executionType: '',
  primaryEquipment: '',
  secondaryEquipment: '',
};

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

function baseProps(exercises: ExercisePrimitives[]): ExerciseCatalogControllerState {
  return {
    draft: initialDraft,
    exercises,
    ultimosPesos: new Map(),
    alternativas: [],
    errorMessage: null,
    feedbackMessage: null,
    isLoading: false,
    isSubmitting: false,
    deletingId: null,
    editingExerciseId: null,
    onChangeField: vi.fn(),
    onChangeMediaLocal: vi.fn(),
    onSubmit: vi.fn(async () => {}),
    onSelectEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onDelete: vi.fn(async () => {}),
    onAddAlternativa: vi.fn(async () => {}),
    onRemoveAlternativa: vi.fn(async () => {}),
    onViewHistorico: vi.fn(),
  };
}

const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text').map((n) => n.props.children as unknown);

async function tocar(r: ReactTestRenderer, texto: string): Promise<void> {
  const botao = r.root.findAllByType('Pressable').find((p) => p.findAllByType('Text').some((t) => t.props.children === texto));
  await act(async () => { (botao!.props as { onPress: () => void }).onPress(); });
}

describe('ExerciseCatalogScreen — filtro de equipamento', () => {
  it('mostra um chip por equipamento e filtra todas as grafias dele', async () => {
    const renderer = await render(createElement(ExerciseCatalogScreen, baseProps([
      makeExercise('e1', 'Prancha', { equipment: 'Peso corporal' }),
      makeExercise('e2', 'Ponte', { equipment: 'Peso Corporal' }),
      makeExercise('e3', 'Pronacao', { equipment: 'Halter' }),
      makeExercise('e4', 'Rosca', { equipment: 'Haltere' }),
      makeExercise('e5', 'Desenvolvimento', { equipment: 'Haltere' }),
    ])));

    const chips = textos(renderer);
    expect(chips.filter((t) => /^peso corporal$/i.test(String(t)))).toHaveLength(1);
    expect(chips).not.toContain('Halter');

    await tocar(renderer, 'Haltere');
    expect(textos(renderer)).toEqual(expect.arrayContaining(['Pronacao', 'Rosca', 'Desenvolvimento']));
    expect(textos(renderer)).not.toContain('Prancha');

    await tocar(renderer, 'Haltere');
    expect(textos(renderer)).not.toContain('Rosca');
  });
});

describe('ExerciseCatalogScreen — busca de substitutos', () => {
  it.each(['lying leg curl', 'Máquina', 'flexora'])('"%s" acha a Mesa Flexora', async (termo) => {
    const editando = makeExercise('e1', 'Stiff com Barra');
    const renderer = await render(createElement(ExerciseCatalogScreen, {
      ...baseProps([
        editando,
        makeExercise('e2', 'Mesa Flexora', { equipment: 'Maquina', nameVariations: ['Lying Leg Curl'] }),
        makeExercise('e3', 'Supino'),
      ]),
      editingExerciseId: 'e1',
    }));
    await tocar(renderer, 'exercises.catalog.addSubstBtn');

    const campo = renderer.root.findAllByType('TextInput').find((n) => n.props.placeholder === 'exercises.catalog.substSearchPlaceholder')!;
    await act(async () => { (campo.props as { onChangeText: (v: string) => void }).onChangeText(termo); });

    expect(textos(renderer)).toContain('Mesa Flexora');
    expect(textos(renderer)).not.toContain('Supino');
  });
});
