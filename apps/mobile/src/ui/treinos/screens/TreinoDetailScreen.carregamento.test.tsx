import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { TreinoDetailControllerState } from '../hooks/useTreinoDetailController';

import { TreinoDetailScreen } from './TreinoDetailScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode)
);

vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'),
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
  KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Modal: (props: Record<string, unknown>) => (props.visible ? createElement('View', {}, props.children as ReactNode) : null),
  Platform: { OS: 'ios' },
  Pressable: host('Pressable'),
  ScrollView: host('ScrollView'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  View: host('View'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string) => key,
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../components/ExercicioCardTreino', () => ({ ExercicioCardTreino: () => null }));
vi.mock('../components/ExercisePickerGroup', () => ({ ExercisePickerGroup: () => null }));
vi.mock('../components/SubstitutosPickerModal', () => ({ SubstitutosPickerModal: () => null }));
vi.mock('../components/ExportarTreinoButton', () => ({
  ExportarTreinoButton: (props: { isExporting: boolean; onPress: () => void }) =>
    createElement('Pressable', { testID: 'exportar-btn', disabled: props.isExporting, onPress: props.onPress },
      createElement('Text', {}, props.isExporting ? 'exportando' : 'exportar')),
}));

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(el); });
  return renderer;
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

const VAZIO = 'Nenhum exercício adicionado. Adicione exercícios do seu catálogo.';
const textos = (r: ReactTestRenderer) =>
  r.root.findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join(''));

// #115: enquanto a ficha carrega, a tela mostra o indicador e não o estado vazio.
describe('TreinoDetailScreen — carregamento (#115)', () => {
  it('mostra o indicador e esconde o estado vazio enquanto carrega', async () => {
    const r = await render(createElement(TreinoDetailScreen, baseProps({ isLoading: true })));
    expect(r.root.findAll((n) => n.type === 'ActivityIndicator')).toHaveLength(1);
    expect(textos(r)).toContain('treinos.detail.carregandoExercicios');
    expect(textos(r)).not.toContain(VAZIO);
  });

  it('mostra o estado vazio só depois que o carregamento termina sem exercícios', async () => {
    const r = await render(createElement(TreinoDetailScreen, baseProps({ isLoading: false })));
    expect(r.root.findAll((n) => n.type === 'ActivityIndicator')).toHaveLength(0);
    expect(textos(r)).not.toContain('treinos.detail.carregandoExercicios');
    expect(textos(r)).toContain(VAZIO);
  });
});
