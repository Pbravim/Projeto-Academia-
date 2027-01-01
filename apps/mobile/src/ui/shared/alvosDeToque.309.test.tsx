import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import { ExerciseCardRow } from '../exercises/components/ExerciseSection';
import { ExerciseCatalogScreen } from '../exercises/screens/ExerciseCatalogScreen';
import { HistoricoExercicioScreen } from '../historico/screens/HistoricoExercicioScreen';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

import { AderenciaCard } from './components/AderenciaCard';

/**
 * Altura tocável de pelo menos 48 (#309). Vale a altura do próprio botão: o hitSlop
 * não passa da área do pai, que nestes casos tem a altura do conteúdo.
 */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));

vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
  SectionList: (props: { ListHeaderComponent?: ReactNode }) => createElement('SectionList', {}, props.ListHeaderComponent),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('./theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('./i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => chave }));
vi.mock('./i18n/localeContext', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('./exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => 1 }));
vi.mock('./components/SessionSeriesTable', () => ({ SessionSeriesTable: () => null }));
vi.mock('./components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('./hooks/useAndroidBack', () => ({ useAndroidBack: () => {} }));
vi.mock('./LineChart', () => ({ LineChart: () => null }));
vi.mock('../exercises/components/ExerciseFormFields', () => ({
  CATEGORIES: [], EQUIPMENTS: [], EXECUTION_TYPES: [], MOVEMENT_PATTERNS: [], PRIMARY_EQUIPMENTS: [],
  ChipPicker: () => null, Field: () => null, MediaFields: () => null, MultiChipPicker: () => null,
}));
vi.mock('../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null, MidiaDoExercicio: () => null }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../perfil/hooks/useBackupSync', () => ({
  useBackupSync: () => ({
    authenticated: true, email: 'a@b.com', busy: false, status: null,
    login: vi.fn(), register: vi.fn(), logout: vi.fn(), syncNow: vi.fn(),
  }),
}));
vi.mock('../perfil/components/EmailVerificationSection', () => ({ EmailVerificationSection: () => null }));

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(el); });
  return r;
}

/** minHeight do botão que mostra o texto, com o estilo em repouso. */
function alturaDoBotao(r: ReactTestRenderer, texto: string): number {
  const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable')
    .find((p) => p.findAll((f) => (f.type as unknown) === 'Text' && [f.props.children].flat().join('') === texto).length > 0);
  if (!botao) throw new Error(`sem botão "${texto}"`);
  const estilo = botao.props.style as unknown;
  const resolvido = typeof estilo === 'function' ? (estilo as (s: { pressed: boolean }) => unknown)({ pressed: false }) : estilo;
  return Math.max(0, ...[resolvido].flat(3).map((s) => (s as { minHeight?: number } | null)?.minHeight ?? 0));
}

const exercicio = {
  id: 'e1', name: 'Supino', normalizedName: 'supino', groupMuscles: ['Peito'], category: 'Composto', equipment: 'Barra',
  mediaLocal: null, musculoAlvo: [], nameVariations: [],
} as unknown as ExercisePrimitives;

describe('alvos de toque', () => {
  it('voltar do histórico do exercício', async () => {
    const r = await render(createElement(HistoricoExercicioScreen, {
      viewModel: { exercicioNome: 'Supino', sessionRows: [], emptyStateMessage: null, rm1ChartPoints: [], plateau: null },
      resumo: null, isLoading: false, errorMessage: null, onRetry: async () => {}, onBack: () => {},
    } as never));
    expect(alturaDoBotao(r, 'common.backArrow')).toBeGreaterThanOrEqual(48);
  });

  it('seletor Semanal/Mensal/Anual', async () => {
    const r = await render(createElement(AderenciaCard, { semanal: [], mensal: [], anual: [] }));
    for (const modo of ['semanal', 'mensal', 'anual']) {
      expect(alturaDoBotao(r, `aderencia.mode.${modo}`)).toBeGreaterThanOrEqual(48);
    }
  });

  it('"Sair" da conta no Perfil', async () => {
    const r = await render(createElement(BackupSyncSection, { backup: { emailVerification: {} } as never }));
    expect(alturaDoBotao(r, 'perfil.backup.sair')).toBeGreaterThanOrEqual(48);
  });

  it('Editar, Histórico e Excluir do cartão do catálogo', async () => {
    const r = await render(createElement(ExerciseCardRow, {
      card: { id: 'e1', title: 'Supino', subtitle: '', meta: '' } as never, exercise: exercicio,
      isFirst: true, isLast: true, isEditing: false, isDeleting: false, anyDeleting: false,
      onSelectEdit: () => {}, onViewHistorico: () => {}, onViewMedia: () => {}, onDelete: async () => {},
    }));
    for (const texto of ['exercises.card.editar', 'exercises.card.historico', 'common.delete']) {
      expect(alturaDoBotao(r, texto)).toBeGreaterThanOrEqual(48);
    }
  });

  it('ordem, filtros e limpar filtros do catálogo', async () => {
    const r = await render(createElement(ExerciseCatalogScreen, {
      draft: { name: '', groupMuscle: '', category: '', equipment: '', musculoAlvo: '' },
      exercises: [exercicio], ultimosPesos: new Map(), alternativas: [], errorMessage: null, feedbackMessage: null,
      isLoading: false, isSubmitting: false, deletingId: null, editingExerciseId: null,
    } as never));
    for (const texto of ['exercises.catalog.sortAZ', 'exercises.catalog.sortUltimoUso', 'Composto', 'Barra']) {
      expect(alturaDoBotao(r, texto)).toBeGreaterThanOrEqual(48);
    }
    const composto = r.root.findAll((n) => (n.type as unknown) === 'Pressable')
      .find((p) => p.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === 'Composto').length > 0)!;
    await act(async () => { (composto.props.onPress as () => void)(); });
    expect(alturaDoBotao(r, 'exercises.catalog.clearFilters')).toBeGreaterThanOrEqual(48);
  });
});
