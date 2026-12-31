import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { TreinoDetailScreen } from './TreinoDetailScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: () => {} }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../components/ExercicioCardTreino', () => ({ ExercicioCardTreino: host('Cartao') }));
vi.mock('../components/ExercisePickerGroup', () => ({ ExercisePickerGroup: () => null }));
vi.mock('../components/SubstitutosPickerModal', () => ({ SubstitutosPickerModal: () => null }));
vi.mock('../components/TreinoDetailHeader', () => ({ TreinoDetailHeader: host('Cabecalho') }));
vi.mock('../presenters/buildTreinoDetailViewModel', () => ({
  buildTreinoDetailViewModel: () => ({ emptyStateMessage: null, exercicios: [{ treinoExercicioId: 'te1', name: 'Supino' }] }),
}));

const te = {
  id: 'te1', exercicioId: 'ex1', ordem: 1, grupoId: null, metodo: 'normal', seriesRecomendadas: 3,
  execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: 60,
};

async function montar() {
  const onExportar = vi.fn(async () => {});
  let temPendencias: (() => boolean) | null = null;
  const props = {
    treino: { id: 't1', name: 'Peito', objetivo: null }, treinoExercicios: [te], availableExercises: [],
    exercisesById: new Map(), alternativasByExercicioId: new Map(), errorMessage: null, feedbackMessage: null,
    isExporting: false, onExportar, registrarPendencias: (tem: (() => boolean) | null) => { temPendencias = tem; },
  } as unknown as Parameters<typeof TreinoDetailScreen>[0];
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(TreinoDetailScreen, props)); });
  const fazer = async (acao: () => void) => { await act(async () => { acao(); }); };
  const exportar = () => fazer(() => r.root.find((n) => n.type === 'Cabecalho').props.onExportar());
  const digitar = () => fazer(() => r.root.find((n) => n.type === 'Cartao').props.onChangeRecs('4', '10', '', '60'));
  const aviso = () => r.root.findAll((n) => n.type === 'ConfirmDialog' && n.props.title === 'treinos.naoSalvo.titulo');
  return { onExportar, exportar, digitar, aviso, fazer, temPendencias: () => temPendencias!() };
}

describe('TreinoDetailScreen — alterações não salvas', () => {
  it('sem alterações exporta direto', async () => {
    const t = await montar();
    expect(t.temPendencias()).toBe(false);
    await t.exportar();
    expect(t.onExportar).toHaveBeenCalled();
    expect(t.aviso()).toHaveLength(0);
  });

  it('com algo digitado avisa; voltar não exporta, continuar exporta', async () => {
    const t = await montar();
    await t.digitar();
    expect(t.temPendencias()).toBe(true);

    await t.exportar();
    await t.fazer(() => t.aviso()[0]!.props.onCancel());
    expect(t.onExportar).not.toHaveBeenCalled();

    await t.exportar();
    await t.fazer(() => t.aviso()[0]!.props.onConfirm());
    expect(t.onExportar).toHaveBeenCalledTimes(1);
  });
});
