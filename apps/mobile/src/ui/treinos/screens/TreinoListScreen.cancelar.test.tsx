import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TreinoListScreen } from './TreinoListScreen';

/** #273 B8: "Novo treino" aberto não tinha como desistir sem o botão voltar do Android. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: () => null, Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../prescricoes/SubstituirFichaPlanejada', () => ({ SubstituirFichaPlanejada: () => null }));
vi.mock('../components/PlanoPickerModal', () => ({ PlanoPickerModal: () => null }));
vi.mock('../components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => chave }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

type Props = Parameters<typeof TreinoListScreen>[0];
const onChangeField = vi.fn();
const props = (over: Partial<Props> = {}) => ({
  draft: { name: '', objetivo: '' }, treinos: [{ id: 't1', name: 'A', objetivo: null, arquivado: false, createdAt: 'x', updatedAt: 'x' }],
  treinosVazios: new Set(), errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null, duplicandoId: null,
  arquivandoId: null, feedbackArquivo: null, onChangeField, onSubmit: vi.fn(), onDelete: vi.fn(), onDuplicate: vi.fn(), onSetArquivado: vi.fn(),
  onSelectTreino: vi.fn(), onImportar: vi.fn(), plano: { plano: {}, isLoading: false, errorMessage: null, diaSelecionado: null },
  ...over,
}) as unknown as Props;

let r: ReactTestRenderer;
const botao = (texto: string) => r.root.findAll((n) => (n.type as unknown) === 'Pressable')
  .find((p) => p.findAll((x) => (x.type as unknown) === 'Text' && x.props.children === texto).length > 0);
const tocar = async (texto: string) => { await act(async () => { botao(texto)!.props.onPress(); }); };
const atualizar = async (over: Partial<Props>) => { await act(async () => { r.update(createElement(TreinoListScreen, props(over))); }); };
const campos = () => r.root.findAll((n) => (n.type as unknown) === 'TextInput');

beforeEach(async () => {
  onChangeField.mockClear();
  await act(async () => { r = TestRenderer.create(createElement(TreinoListScreen, props())); });
});

describe('TreinoListScreen — cancelar "Novo treino"', () => {
  it('só aparece com o formulário aberto', async () => {
    expect(botao('common.cancel')).toBeUndefined();
    await tocar('treinos.list.novoTreino');
    expect(botao('common.cancel')).toBeDefined();
  });

  it('fecha o formulário e descarta o que foi digitado', async () => {
    await tocar('treinos.list.novoTreino');
    await atualizar({ draft: { name: 'Peito', objetivo: 'Força' } });
    await tocar('common.cancel');

    expect(campos()).toHaveLength(0);
    expect(onChangeField.mock.calls).toEqual([['name', ''], ['objetivo', '']]);
  });

  it('durante o envio não cancela: o treino já está sendo criado', async () => {
    await atualizar({ draft: { name: 'Peito', objetivo: '' }, isSubmitting: true });
    expect(botao('common.cancel')!.props.disabled).toBe(true);
  });
});
