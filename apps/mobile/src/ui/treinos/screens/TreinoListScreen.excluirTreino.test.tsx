import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type TreinoListControllerDependencies, useTreinoListController } from '../hooks/useTreinoListController';

import { TreinoListScreen } from './TreinoListScreen';

/** Excluir treino pelo menu, com o controlador e o diálogo de verdade: o histórico fica, salvo se a caixa for marcada. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Modal: (props: Record<string, unknown>) => (props.visible ? createElement('Modal', props, props.children as ReactNode) : null),
  Text: host('Text'), TextInput: host('TextInput'), View: host('View'), Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/PlanoPickerModal', () => ({ PlanoPickerModal: () => null }));
vi.mock('../components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR', translate: (_l: string, chave: string) => chave,
  useT: () => (chave: string, v?: { nome?: string }) => (v?.nome ? `${chave} ${v.nome}` : chave),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const treino = (id: string, name: string) => ({ id, name, objetivo: null, createdAt: 'x', updatedAt: 'x' });
const excluir = vi.fn(async (..._args: unknown[]) => {});
const CAIXA = 'treinos.list.apagarHistorico';
const FICA = 'treinos.list.confirmDeleteMessage';
const APAGA = 'treinos.list.confirmDeleteMessageComHistorico';
const ANDAMENTO = 'treinos.list.confirmDeleteEmAndamento';
const TALVEZ_ANDAMENTO = 'treinos.list.confirmDeleteTalvezEmAndamento';

let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const textos = () => nos('Modal').flatMap((m) => m.findAll((n) => (n.type as unknown) === 'Text')).map((n) => n.props.children);
const caixa = () => nos('Pressable').find((n) => n.props.accessibilityRole === 'checkbox')!;
const tocar = (no: { props: Record<string, unknown> }) => act(async () => { (no.props.onPress as () => void)(); });
const noMenu = (id: string) => nos('View').find((n) => n.props.testID === `treino-menu-${id}`)!
  .findAll((n) => (n.type as unknown) === 'Pressable').at(-1)!;
const botoesDoDialogo = () => nos('Modal')[0].findAll((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityRole === 'button');
const confirmar = () => tocar(botoesDoDialogo().at(-1)!);
const voltar = () => tocar(botoesDoDialogo()[0]);

async function montar(temSessaoEmAndamento?: (id: string) => Promise<boolean>) {
  const dependencies = {
    listTreinos: { execute: async () => [treino('a', 'Peito'), treino('b', 'Costas')] },
    countExerciciosByTreino: async () => ({ a: 1, b: 1 }), onTreinosSincronizados: () => () => {},
    deleteTreino: { execute: excluir }, temSessaoEmAndamento, logger: { error: () => {} },
  } as unknown as TreinoListControllerDependencies;
  const plano = { plano: {}, isLoading: false, errorMessage: null, diaSelecionado: null } as never;
  const Tela = () => createElement(TreinoListScreen, {
    ...useTreinoListController(dependencies, () => {}), plano, onImportar: () => {},
  });
  await act(async () => { r = TestRenderer.create(createElement(Tela)); });
}

beforeEach(() => { excluir.mockClear(); });

describe('Excluir treino: o que acontece com o histórico', () => {
  it('a caixa começa desmarcada e confirmar sem mexer nela mantém o histórico', async () => {
    await montar();
    await tocar(noMenu('a'));

    expect(caixa().props.accessibilityState).toEqual({ checked: false });
    expect(caixa().props.accessibilityLabel).toBe(CAIXA);
    expect(textos()).toContain(FICA);
    await confirmar();
    expect(excluir.mock.calls).toEqual([['a']]);
  });

  it('marcada, o texto passa a dizer que as sessões também saem, e é isso que é pedido', async () => {
    await montar();
    await tocar(noMenu('a'));
    await tocar(caixa());

    expect(caixa().props.accessibilityState).toEqual({ checked: true });
    expect(textos()).toContain(APAGA);
    expect(textos()).not.toContain(FICA);
    await confirmar();
    expect(excluir.mock.calls).toEqual([['a', { apagarHistorico: true }]]);
  });

  it('marcar e desistir não deixa a caixa marcada para o próximo treino', async () => {
    await montar();
    await tocar(noMenu('a'));
    await tocar(caixa());
    await voltar();
    await tocar(noMenu('b'));

    expect(caixa().props.accessibilityState).toEqual({ checked: false });
    await confirmar();
    expect(excluir.mock.calls).toEqual([['b']]);
  });

  it('avisa que a sessão em andamento será descartada, só no treino que tem uma', async () => {
    await montar(async (id) => id === 'a');
    await tocar(noMenu('a'));
    expect(textos()).toContain(ANDAMENTO);
    await voltar();
    await tocar(noMenu('b'));
    expect(textos()).toContain(FICA);
    expect(textos()).not.toContain(ANDAMENTO);
  });

  it('não pergunta antes de saber se há sessão em andamento', async () => {
    let responder: (tem: boolean) => void = () => {};
    await montar(() => new Promise((ok) => { responder = ok; }));
    await tocar(noMenu('a'));
    expect(nos('Modal')).toHaveLength(0);
    await act(async () => { responder(true); });
    expect(textos()).toContain(ANDAMENTO);
  });

  it('sem conseguir conferir, avisa do risco em vez de calar', async () => {
    await montar(async () => { throw new Error('banco ocupado'); });
    await tocar(noMenu('a'));
    expect(textos()).toContain(TALVEZ_ANDAMENTO);
  });

  it('caixa e botões têm alvo de toque de 48 e ficam ao alcance do leitor de tela', async () => {
    await montar();
    await tocar(noMenu('a'));
    const estilo = (n: { props: Record<string, unknown> }) =>
      Object.assign({}, ...[(n.props.style as (e: object) => unknown)({ pressed: false })].flat(3).filter(Boolean)) as { minHeight?: number };
    const alvos = [caixa(), ...botoesDoDialogo()];
    expect(alvos).toHaveLength(3);
    for (const alvo of alvos) expect(estilo(alvo).minHeight).toBeGreaterThanOrEqual(48);
    // O fundo e o cartão recebem toque, mas não podem virar um elemento só que esconde os de dentro.
    const camadas = nos('Modal')[0].findAll((n) => (n.type as unknown) === 'Pressable' && !n.props.accessibilityRole);
    expect(camadas.map((n) => n.props.accessible)).toEqual([false, false]);
  });
});
