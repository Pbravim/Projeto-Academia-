import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { translate } from '../../shared/i18n/core';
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

function extractText(node: unknown, seen = new Set<unknown>()): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((n) => extractText(n, seen)).join('');
  if (typeof node === 'object') {
    if (seen.has(node)) return '';
    seen.add(node);
    const children = (node as { props?: { children?: unknown } }).props?.children;
    return extractText(children, seen);
  }
  return '';
}

function texts(renderer: ReactTestRenderer): string[] {
  return renderer.root.findAllByType('Text' as never).map((n) => extractText(n.props.children));
}

function hasText(renderer: ReactTestRenderer, substr: string): boolean {
  return texts(renderer).some((t) => t.includes(substr));
}

function pressableWithText(renderer: ReactTestRenderer, text: string) {
  return renderer.root
    .findAll((node) => node.type === 'Pressable')
    .find((p) => extractText(p.props.children).includes(text));
}

function byTestID(renderer: ReactTestRenderer, testID: string) {
  const found = renderer.root.findAll((n) => n.props.testID === testID);
  return found[0];
}

function textInputs(renderer: ReactTestRenderer) {
  return renderer.root.findAll((n) => n.type === 'TextInput');
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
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

function te(id: string, exercicioId: string, ordem: number, extras: Partial<TreinoExercicioPrimitives> = {}): TreinoExercicioPrimitives {
  return {
    id,
    treinoId: 't1',
    exercicioId,
    ordem,
    seriesRecomendadas: null,
    execucoesRecomendadas: null,
    cargaPadrao: null,
    tempoDescansoSegundos: null,
    metodo: 'normal',
    grupoId: null,
    duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null,
    intensidadeRecomendada: null,
    ...extras,
  };
}

function threeSingles(): { exercisesById: Map<string, ExercisePrimitives>; treinoExercicios: TreinoExercicioPrimitives[] } {
  const exercisesById = new Map([
    ['e1', ex('e1', 'Supino')],
    ['e2', ex('e2', 'Remada')],
    ['e3', ex('e3', 'Agachamento')],
  ]);
  const treinoExercicios = [te('t1', 'e1', 1), te('t2', 'e2', 2), te('t3', 'e3', 3)];
  return { exercisesById, treinoExercicios };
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

// #121: voltar do detalhe com uma sessão ativa não pode prender a pessoa no aviso.
describe('TreinoDetailScreen — voltar com sessão ativa (#121)', () => {
  const sessao = { id: 's1', treinoNomeSnapshot: 'Peito' };

  async function abrir(overrides: Partial<TreinoDetailControllerState>) {
    return render(createElement(TreinoDetailScreen, baseProps({
      treinoExercicios: [te('t3', 'e3', 1)],
      exercisesById: new Map([['e3', ex('e3', 'Agachamento')]]),
      ...overrides,
    })));
  }

  async function voltarFisico() {
    await act(async () => { backState.cb!(); });
    await flush();
  }

  it('sem alterações, volta direto e preserva a sessão', async () => {
    const props = { getSessaoAtiva: vi.fn().mockResolvedValue(sessao), cancelarSessao: vi.fn(),
      onUpdateRecomendacoes: vi.fn(), onBack: vi.fn(), onGoToSessao: vi.fn() };
    const renderer = await abrir(props);

    await voltarFisico();

    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(byTestID(renderer, 'confirm').props.visible).toBe(false);
    expect(props.cancelarSessao).not.toHaveBeenCalled();
    expect(props.onUpdateRecomendacoes).not.toHaveBeenCalled();
    expect(props.onGoToSessao).not.toHaveBeenCalled();
  });

  it('a seta do cabeçalho segue a mesma regra', async () => {
    const props = { getSessaoAtiva: vi.fn().mockResolvedValue(sessao), cancelarSessao: vi.fn(), onBack: vi.fn() };
    const renderer = await abrir(props);
    const seta = renderer.root.findAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'common.backArrow')[0];

    await act(async () => { seta.props.onPress(); });
    await flush();

    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(props.cancelarSessao).not.toHaveBeenCalled();
  });

  it('com alterações, oferece descartar e voltar mantendo a sessão', async () => {
    const props = { getSessaoAtiva: vi.fn().mockResolvedValue(sessao), cancelarSessao: vi.fn(),
      onUpdateRecomendacoes: vi.fn(), onBack: vi.fn(), onGoToSessao: vi.fn() };
    const renderer = await abrir(props);
    await act(async () => { byTestID(renderer, 'card-t3').props.onChangeRecs('3', '10', '20', '60'); });

    await voltarFisico();
    const dialogo = byTestID(renderer, 'confirm');
    expect(dialogo.props.visible).toBe(true);
    expect(dialogo.props.cancelLabel).toBe('treinos.detail.sessaoConflito.descartarLabel');

    await act(async () => { dialogo.props.onCancel(); });
    await flush();

    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(props.onUpdateRecomendacoes).not.toHaveBeenCalled();
    expect(props.cancelarSessao).not.toHaveBeenCalled();
    expect(props.onGoToSessao).not.toHaveBeenCalled();
  });

  it('o botão Salvar treino mantém o aviso com Continuar sessão', async () => {
    const props = { getSessaoAtiva: vi.fn().mockResolvedValue(sessao), onBack: vi.fn() };
    const renderer = await abrir(props);

    await act(async () => { pressableWithText(renderer, 'treinos.detail.salvarTreino')!.props.onPress(); });
    await flush();

    const dialogo = byTestID(renderer, 'confirm');
    expect(dialogo.props.visible).toBe(true);
    expect(dialogo.props.cancelLabel).toBe('treinos.detail.sessaoConflito.cancelLabel');
    expect(props.onBack).not.toHaveBeenCalled();
  });
});
