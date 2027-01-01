import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import { AddExercicioSection } from '../sessao/components/AddExercicioSection';
import { ExercicioCardTreino } from '../treinos/components/ExercicioCardTreino';
import { ExercisePickerGroup } from '../treinos/components/ExercisePickerGroup';
import { SubstitutosPickerModal } from '../treinos/components/SubstitutosPickerModal';

import { ExerciseCatalogScreen } from './screens/ExerciseCatalogScreen';

/** #170: o catálogo guarda a categoria em inglês ("Flexibility"); na tela ela aparece no idioma do app. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  SectionList: (props: { ListHeaderComponent?: ReactNode }) => createElement('View', {}, props.ListHeaderComponent),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../shared/components/JanelaDoApp', () => ({ JanelaDoApp: host('JanelaDoApp') }));
vi.mock('../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('./components/ExerciseFormFields', () => ({
  CATEGORIES: [], EQUIPMENTS: [], EXECUTION_TYPES: [], MOVEMENT_PATTERNS: [], PRIMARY_EQUIPMENTS: [],
  ChipPicker: () => null, Field: () => null, MediaFields: () => null, MultiChipPicker: () => null,
}));
vi.mock('./components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('./components/ExerciseSection', () => ({ ExerciseCardRow: () => null, ExerciseSectionHeader: () => null }));

const nada = vi.fn();
const alongamento = {
  id: 'e1', name: 'Alongamento de peito', normalizedName: 'alongamento de peito', groupMuscles: ['Peito'], category: 'Flexibility',
  equipment: null, nameVariations: [], primaryEquipment: null, secondaryEquipment: null, mediaLocal: null, mediaOnline: null, musculoAlvo: [],
} as unknown as ExercisePrimitives;

async function textos(elemento: ReactElement, aoAbrir?: (r: ReactTestRenderer) => void): Promise<string[]> {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(elemento); });
  if (aoAbrir) await act(async () => { aoAbrir(r); });
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
}
const abrirPrimeiroGrupo = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Pressable')[0].props.onPress();

describe('categoria do exercício no idioma do app (#170)', () => {
  it('em "Adicionar exercício" da sessão', async () => {
    expect(await textos(<AddExercicioSection availableExercises={[alongamento]} onAdd={nada} />, abrirPrimeiroGrupo))
      .toContain('Peito · Alongamento');
  });

  it('no seletor de exercícios do treino', async () => {
    expect(await textos(
      <ExercisePickerGroup group="Peito" items={[alongamento]} selected={new Set()} forceExpanded hasSelection={false}
        onToggleSelect={nada} onAdd={nada} onViewMedia={nada} />,
    )).toContain('Peito · Alongamento');
  });

  it('na escolha de substitutos', async () => {
    expect(await textos(
      <SubstitutosPickerModal visible excludeExercicioId="" currentAlternativaIds={new Set()} allExercises={[alongamento]} onAdd={nada} onClose={nada} />,
      abrirPrimeiroGrupo,
    )).toContain('Alongamento');
  });

  it('no cartão do exercício dentro do treino', async () => {
    const props = {
      item: {
        treinoExercicioId: 'te1', exercicioId: 'e1', name: 'Rosca', groupMuscle: 'Peito', category: 'Warm-Up', ordem: 1, isFirst: true, isLast: true,
        metodo: 'normal', grupoId: null,
      },
      seriesRecomendadas: 3, execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: null, alternativas: [], canVincular: false,
      onSairDoGrupo: null,
    } as unknown as Parameters<typeof ExercicioCardTreino>[0];
    expect(await textos(<ExercicioCardTreino {...props} />)).toContain('Peito · Aquecimento');
  });

  it('nas sugestões de "Novo exercício"', async () => {
    const props = {
      exercises: [alongamento], ultimosPesos: new Map(), draft: { name: 'along', groupMuscle: '', category: '', equipment: '', musculoAlvo: '' },
      editingExerciseId: null, isEditing: false, isLoading: false, isSubmitting: false, errorMessage: null, feedbackMessage: null,
      onChangeField: nada, onSelectEdit: nada, onCancelEdit: nada, onSubmit: nada, onDelete: nada,
    } as unknown as Parameters<typeof ExerciseCatalogScreen>[0];
    const vistos = await textos(<ExerciseCatalogScreen {...props} />, (r) => {
      const novo = r.root.findAll((n) => (n.type as unknown) === 'Pressable'
        && n.findAll((f) => (f.type as unknown) === 'Text' && String(f.props.children).includes('newFormTitle')).length > 0)[0];
      novo.props.onPress();
    });
    expect(vistos).toContain('Peito · Alongamento');
  });
});
