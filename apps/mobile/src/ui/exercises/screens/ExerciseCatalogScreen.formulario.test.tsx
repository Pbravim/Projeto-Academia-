import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseCatalogControllerState, ExerciseDraft } from '../hooks/useExerciseCatalogController';

import { ExerciseCatalogScreen } from './ExerciseCatalogScreen';

/** #163: o formulário "Novo exercício" abre sob demanda; busca e grupos ficam no topo da aba. */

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
  Field: (props: { label: string }) => createElement('Text', {}, `campo:${props.label}`),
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

const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text').map((n) => String(n.props.children));
const botao = (r: ReactTestRenderer, rotulo: string) =>
  r.root.findAllByType('Pressable').find((p) => p.findAllByType('Text').some((x) => String(x.props.children) === rotulo))!;

describe('ExerciseCatalogScreen — formulário sob demanda (#163)', () => {
  const exercicios = [makeExercise('e1', 'Supino reto')];

  it('abre mostrando a busca e os grupos, sem o formulário', async () => {
    const r = await render(createElement(ExerciseCatalogScreen, baseProps(exercicios)));
    expect(textos(r)).not.toContain('campo:exercises.form.nome');
    expect(textos(r)).toContain('+ exercises.catalog.newFormTitle');
    expect(r.root.findAllByType('TextInput')).toHaveLength(1);
    expect(textos(r)).toContain('Peito');
  });

  it('o botão abre o formulário e "cancelar" fecha de novo', async () => {
    const r = await render(createElement(ExerciseCatalogScreen, baseProps(exercicios)));
    await act(async () => { botao(r, '+ exercises.catalog.newFormTitle').props.onPress(); });
    expect(textos(r)).toContain('campo:exercises.form.nome');
    expect(textos(r)).not.toContain('+ exercises.catalog.newFormTitle');

    await act(async () => { botao(r, 'common.cancel').props.onPress(); });
    expect(textos(r)).not.toContain('campo:exercises.form.nome');
  });

  it('editar um exercício abre o formulário, e cancelar encerra a edição', async () => {
    const props = { ...baseProps(exercicios), editingExerciseId: 'e1' };
    const r = await render(createElement(ExerciseCatalogScreen, props));
    expect(textos(r)).toContain('campo:exercises.form.nome');
    expect(textos(r)).toContain('exercises.catalog.editingFormTitle');

    await act(async () => { botao(r, 'common.cancel').props.onPress(); });
    expect(props.onCancelEdit).toHaveBeenCalled();
  });

  it('erro (ex.: falha ao carregar) continua visível mesmo sem abrir o formulário', async () => {
    const r = await render(createElement(ExerciseCatalogScreen, { ...baseProps(exercicios), errorMessage: 'falhou' }));
    expect(textos(r)).toContain('falhou');
  });
});
