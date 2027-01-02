import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { TreinoListScreen } from './TreinoListScreen';

/** #309: o seletor do dia precisa conhecer o treino arquivado para marcá-lo. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: () => null, Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../prescricoes/SubstituirFichaPlanejada', () => ({ SubstituirFichaPlanejada: host('SubstituirFichaPlanejada') }));
vi.mock('../components/PlanoPickerModal', () => ({ PlanoPickerModal: host('PlanoPickerModal') }));
vi.mock('../components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => chave }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

type Props = Parameters<typeof TreinoListScreen>[0];
const treino = (id: string, arquivado: boolean) => ({ id, name: id, objetivo: null, arquivado, createdAt: 'x', updatedAt: 'x' });

async function renderizar(plano: Record<string, unknown>) {
  const props = {
    draft: { name: '', objetivo: '' }, treinos: [treino('ativo', false), treino('velho', true)],
    treinosVazios: new Set(), errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null, duplicandoId: null,
    arquivandoId: null, feedbackArquivo: null, onChangeField: vi.fn(), onSubmit: vi.fn(), onDelete: vi.fn(), onDuplicate: vi.fn(), onSetArquivado: vi.fn(),
    onSelectTreino: vi.fn(), onImportar: vi.fn(),
    plano: { plano: { ter: 'velho' }, isLoading: false, errorMessage: null, diaSelecionado: 'ter', ...plano },
  } as unknown as Props;
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(TreinoListScreen, props)); });
  return r;
}

const ids = (treinos: { id: string }[]) => treinos.map(({ id }) => id);

describe('TreinoListScreen — seletor do dia com treino arquivado', () => {
  it('entrega ao seletor também o arquivado, que ele usa só para marcar o dia', async () => {
    const r = await renderizar({});
    const seletor = r.root.findByType('PlanoPickerModal' as never);
    expect(ids(seletor.props.treinos)).toEqual(['ativo', 'velho']);
    expect(seletor.props.treinoAtualId).toBe('velho');
  });

  it('a substituição de ficha continua oferecendo só treinos ativos', async () => {
    const r = await renderizar({
      diasConectados: { ter: { dia: 'ter', prescricaoId: 'f1', nome: 'Ficha', aguardandoSubstituicao: true } },
      substituicoes: {},
    });
    expect(ids(r.root.findByType('SubstituirFichaPlanejada' as never).props.treinosLocais)).toEqual(['ativo']);
  });
});
