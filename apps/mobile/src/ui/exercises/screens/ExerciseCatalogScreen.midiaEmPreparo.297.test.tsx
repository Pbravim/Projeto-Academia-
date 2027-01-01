import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExerciseCatalogControllerState } from '../hooks/useExerciseCatalogController';

import { ExerciseCatalogScreen } from './ExerciseCatalogScreen';

/** #297: "Salvar" espera a cópia da mídia escolhida e diz o porquê. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
  SectionList: (props: { ListHeaderComponent?: ReactNode }) => createElement('View', {}, props.ListHeaderComponent ?? null),
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const cores = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(cores), useTheme: () => cores };
});
vi.mock('../components/ExerciseFormFields', () => ({
  CATEGORIES: [], EQUIPMENTS: [], EXECUTION_TYPES: [], MOVEMENT_PATTERNS: [], PRIMARY_EQUIPMENTS: [],
  ChipPicker: () => null, Field: () => null, MultiChipPicker: () => null, MediaFields: host('MediaFields'),
}));
vi.mock('../components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../components/ExerciseSection', () => ({ ExerciseCardRow: () => null, ExerciseSectionHeader: () => null }));
vi.mock('../exerciseMetadataLabels', () => ({ metadataLabel: (_campo: string, valor: string) => valor }));

const estado = (midiaEmPreparo: boolean): ExerciseCatalogControllerState => ({
  draft: {
    name: 'Remada', groupMuscle: 'Costas', category: '', equipment: '', mediaOnline: '', mediaLocal: null, musculoAlvo: '',
    movementPattern: '', executionType: '', primaryEquipment: '', secondaryEquipment: '',
  },
  exercises: [], ultimosPesos: new Map(), alternativas: [], errorMessage: null, feedbackMessage: null,
  isLoading: false, isSubmitting: false, deletingId: null, editingExerciseId: 'meu',
  midiaEmPreparo, onIniciarPreparoDaMidia: vi.fn(),
  onChangeField: vi.fn(), onChangeMediaLocal: vi.fn(), onSubmit: vi.fn(), onSelectEdit: vi.fn(), onCancelEdit: vi.fn(),
  onDelete: vi.fn(), onAddAlternativa: vi.fn(), onRemoveAlternativa: vi.fn(), onViewHistorico: vi.fn(),
});

async function abrir(props: ExerciseCatalogControllerState): Promise<ReactTestRenderer> {
  let tela!: ReactTestRenderer;
  await act(async () => { tela = TestRenderer.create(createElement(ExerciseCatalogScreen, props)); });
  return tela;
}
const botao = (tela: ReactTestRenderer, rotulo: string) => tela.root.findAllByType('Pressable' as never)
  .find((p) => p.findAllByType('Text' as never).some((t) => t.props.children === rotulo));

describe('botão de salvar', () => {
  it('fica desativado e avisa enquanto a mídia é preparada', async () => {
    const tela = await abrir(estado(true));
    expect(botao(tela, 'exercises.catalog.saveEdit')).toBeUndefined();
    expect(botao(tela, 'exercises.media.preparando')?.props)
      .toMatchObject({ disabled: true, accessibilityState: { disabled: true, busy: true } });
  });

  it('volta ao normal quando ela fica pronta', async () => {
    const tela = await abrir(estado(false));
    expect(botao(tela, 'exercises.catalog.saveEdit')?.props)
      .toMatchObject({ disabled: false, accessibilityState: { disabled: false, busy: false } });
  });

  it('fechar o "Novo exercício" deixa de esperar a mídia, sem apagar o rascunho', async () => {
    const props = { ...estado(true), editingExerciseId: null, onEncerrarPreparoDaMidia: vi.fn() };
    const tela = await abrir(props);
    const tocar = (rotulo: string) => act(async () => { (botao(tela, rotulo)!.props as { onPress: () => void }).onPress(); });
    await tocar('+ exercises.catalog.newFormTitle');
    expect(props.onEncerrarPreparoDaMidia).not.toHaveBeenCalled();
    await tocar('common.cancel');
    expect(props.onEncerrarPreparoDaMidia).toHaveBeenCalledTimes(1);
    expect(props.onCancelEdit).not.toHaveBeenCalled();
  });

  it('o campo de mídia recebe o aviso mesmo depois de recolhido e aberto de novo', async () => {
    const props = estado(true);
    const tela = await abrir(props);
    await act(async () => { (botao(tela, 'exercises.form.maisDetalhes')!.props as { onPress: () => void }).onPress(); });
    expect(tela.root.findByType('MediaFields' as never).props)
      .toMatchObject({ emPreparo: true, onIniciarPreparo: props.onIniciarPreparoDaMidia });
  });
});
