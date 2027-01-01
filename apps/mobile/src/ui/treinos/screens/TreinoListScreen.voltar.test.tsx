import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { TreinoListScreen } from './TreinoListScreen';

/** "Novo treino" fecha com o voltar do Android, sem jogar fora o que foi digitado. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: () => null, Pressable: host('Pressable'),
  ScrollView: host('ScrollView'), Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
  Platform: { OS: 'android' },
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../prescricoes/SubstituirFichaPlanejada', () => ({ SubstituirFichaPlanejada: () => null }));
vi.mock('../components/PlanoPickerModal', () => ({ PlanoPickerModal: () => null }));
vi.mock('../components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

type Props = Parameters<typeof TreinoListScreen>[0];
const props = (over: Partial<Props> = {}) => ({
  draft: { name: '', objetivo: '' }, treinos: [{ id: 't1', name: 'A', objetivo: null, arquivado: false, createdAt: 'x', updatedAt: 'x' }],
  treinosVazios: new Set(), errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false,
  deletingId: null, duplicandoId: null, arquivandoId: null, feedbackArquivo: null,
  onChangeField: vi.fn(), onSubmit: vi.fn(), onDelete: vi.fn(), onDuplicate: vi.fn(), onSetArquivado: vi.fn(),
  onSelectTreino: vi.fn(), reload: vi.fn(), onImportar: vi.fn(),
  plano: { plano: {}, isLoading: false, errorMessage: null, diaSelecionado: null, onSelectDia: vi.fn(), onSetTreino: vi.fn(), onClosePicker: vi.fn(), reload: vi.fn() },
  ...over,
}) as unknown as Props;

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const arvore = (p: Props) => createElement(VoltarContext.Provider, { value: pilha }, createElement(TreinoListScreen, p));
const atualizar = async (p: Props) => { await act(async () => { r.update(arvore(p)); }); };
const campos = () => r.root.findAll((n) => n.type === ('TextInput' as never));
const voltar = async () => {
  let fechou = false;
  await act(async () => { fechou = pilha.fecharTopo(); });
  return fechou;
};
const abrirFormulario = async () => {
  const botao = r.root.findAll((n) => n.type === ('Pressable' as never))
    .find((p) => p.findAll((x) => x.type === ('Text' as never) && x.props.children === 'treinos.list.novoTreino').length > 0)!;
  await act(async () => { botao.props.onPress(); });
};

beforeEach(async () => {
  pilha = criarPilhaDeVoltar();
  await act(async () => { r = TestRenderer.create(arvore(props())); });
});

describe('TreinoListScreen — voltar do Android', () => {
  it('sem formulário aberto não segura o voltar', async () => {
    expect(await voltar()).toBe(false);
  });

  it('fecha "Novo treino" e só então libera o voltar', async () => {
    await abrirFormulario();
    expect(campos()).toHaveLength(1);

    expect(await voltar()).toBe(true);
    expect(campos()).toHaveLength(0);
    expect(await voltar()).toBe(false);
  });

  it('com nome digitado também fecha, e reabrir mostra o rascunho', async () => {
    await abrirFormulario();
    const comNome = props({ draft: { name: 'Peito', objetivo: '' } });
    await atualizar(comNome);

    await voltar();
    expect(campos()).toHaveLength(0);

    await abrirFormulario();
    expect(campos()[0].props.value).toBe('Peito');
  });

  it('um aviso novo (ex.: treino excluído) volta a aparecer depois de fechado', async () => {
    await abrirFormulario();
    await voltar();
    await atualizar(props({ feedbackMessage: 'Excluído' }));

    expect(r.root.findAll((n) => n.type === ('Text' as never) && n.props.children === 'Excluído')).toHaveLength(1);
  });

  it('enquanto cria o treino, o voltar não fecha nem muda de aba', async () => {
    await abrirFormulario();
    await atualizar(props({ draft: { name: 'Peito', objetivo: '' }, isSubmitting: true }));

    expect(await voltar()).toBe(true);
    expect(campos()).toHaveLength(1);
  });
});
