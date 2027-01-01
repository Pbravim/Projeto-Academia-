import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { TreinoListScreen } from './TreinoListScreen';

/** Duplicar, arquivar e excluir saíram da frente de cada treino: ficam no menu "mais ações". */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: () => null, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Text: host('Text'), TextInput: host('TextInput'), View: host('View'), Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../components/PlanoPickerModal', () => ({ PlanoPickerModal: () => null }));
vi.mock('../components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR', useT: () => (chave: string, v?: { nome?: string }) => (v?.nome ? `${chave} ${v.nome}` : chave),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const treino = (id: string, name: string) => ({ id, name, objetivo: null, createdAt: 'x', updatedAt: 'x' });
const acoes = { onDuplicate: vi.fn(), onDelete: vi.fn(), onSetArquivado: vi.fn() };
let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;

const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const estilo = (no: { props: Record<string, unknown> }) => Object.assign({}, ...[no.props.style].flat(5).filter(Boolean)) as Record<string, unknown>;
const menu = (id: string) => nos('View').find((n) => n.props.testID === `treino-menu-${id}`)!;
const aberto = (id: string) => estilo(menu(id)).display !== 'none';
const mais = (nome: string) => nos('Pressable').find((n) => n.props.accessibilityLabel === `treinos.list.maisAcoes ${nome}`)!;
/** As ações continuam montadas com o menu fechado, mas ali ninguém as vê nem toca: só valem com ele aberto. */
const noMenu = (id: string, texto: string) => (aberto(id) ? menu(id).findAll((n) => (n.type as unknown) === 'Pressable') : [])
  .find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const tocar = (no: { props: Record<string, unknown> }) => act(async () => { (no.props.onPress as () => void)(); });

async function montar(extra: Record<string, unknown> = {}) {
  const props = {
    draft: { name: '', objetivo: '' }, treinos: [treino('a', 'Peito'), treino('b', 'Costas')], treinosVazios: new Set(),
    errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null, duplicandoId: null, arquivandoId: null,
    feedbackArquivo: null, onChangeField: vi.fn(), onSubmit: vi.fn(), onSelectTreino: vi.fn(), reload: vi.fn(), onImportar: vi.fn(),
    plano: { plano: {}, isLoading: false, errorMessage: null, diaSelecionado: null }, ...acoes, ...extra,
  } as unknown as Parameters<typeof TreinoListScreen>[0];
  pilha = criarPilhaDeVoltar();
  await act(async () => {
    r = TestRenderer.create(createElement(VoltarContext.Provider, { value: pilha }, createElement(TreinoListScreen, props)));
  });
}

beforeEach(() => { Object.values(acoes).forEach((fn) => fn.mockClear()); });

describe('Lista de treinos — menu "mais ações"', () => {
  it('começa fechado; abre só no treino tocado e fecha no segundo toque', async () => {
    await montar();
    expect([aberto('a'), aberto('b')]).toEqual([false, false]);
    expect(mais('Peito').props.accessibilityState).toEqual({ expanded: false });

    await tocar(mais('Peito'));
    expect([aberto('a'), aberto('b')]).toEqual([true, false]);
    expect(mais('Peito').props.accessibilityState).toEqual({ expanded: true });

    await tocar(mais('Costas'));
    expect([aberto('a'), aberto('b')]).toEqual([false, true]);
    await tocar(mais('Costas'));
    expect(aberto('b')).toBe(false);
  });

  it('com o menu fechado não há ação ao alcance; aberto, há as três; fechado de novo, nenhuma', async () => {
    await montar();
    const acoesDe = (id: string) => ['treinos.list.duplicar', 'treinos.list.arquivo.arquivar', 'common.delete'].filter((texto) => noMenu(id, texto));
    expect(acoesDe('a')).toEqual([]);
    await tocar(mais('Peito'));
    expect(acoesDe('a')).toHaveLength(3);
    expect(acoesDe('b')).toEqual([]);
    await tocar(mais('Peito'));
    expect(acoesDe('a')).toEqual([]);
  });

  it('o voltar do Android fecha o menu antes de sair da aba', async () => {
    await montar();
    await tocar(mais('Peito'));
    let fechou = false;
    await act(async () => { fechou = pilha.fecharTopo(); });
    expect(fechou).toBe(true);
    expect(aberto('a')).toBe(false);
    expect(pilha.fecharTopo()).toBe(false);
  });

  it('cada ação vale para o treino do menu e fecha o menu; excluir ainda pergunta', async () => {
    await montar();
    await tocar(mais('Costas'));
    await tocar(noMenu('b', 'treinos.list.duplicar'));
    expect(acoes.onDuplicate).toHaveBeenCalledExactlyOnceWith('b');
    expect(aberto('b')).toBe(false);

    await tocar(mais('Costas'));
    await tocar(noMenu('b', 'treinos.list.arquivo.arquivar'));
    expect(acoes.onSetArquivado).toHaveBeenCalledExactlyOnceWith('b', true);

    await tocar(mais('Costas'));
    await tocar(noMenu('b', 'common.delete'));
    expect(aberto('b')).toBe(false);
    expect(acoes.onDelete).not.toHaveBeenCalled();
    const pergunta = nos('ConfirmDialog').find((n) => n.props.visible)!;
    expect(pergunta.props.destructive).toBe(true);
    await act(async () => { (pergunta.props.onConfirm as () => void)(); });
    expect(acoes.onDelete).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('com a ação em curso o menu daquele treino continua à vista', async () => {
    await montar({ duplicandoId: 'a' });
    expect([aberto('a'), aberto('b')]).toEqual([true, false]);
    expect(noMenu('a', 'treinos.list.duplicando').props.disabled).toBe(true);
  });

  it('alvos de 48 e excluir na cor de erro', async () => {
    await montar();
    const dos = (no: { props: Record<string, unknown> }) => estilo({ props: { style: (no.props.style as (e: object) => unknown)({ pressed: false }) } });
    expect(dos(mais('Peito'))).toMatchObject({ width: 48, minHeight: 48 });
    await tocar(mais('Peito'));
    for (const texto of ['treinos.list.duplicar', 'treinos.list.arquivo.arquivar', 'common.delete']) {
      expect(dos(noMenu('a', texto)).minHeight).toBe(48);
    }
    const excluir = noMenu('a', 'common.delete').findAll((n) => (n.type as unknown) === 'Text')[0];
    expect(estilo(excluir).color).toBe('error');
  });
});

it('a seta fica separada do texto, que quebra linha sem encostar nela', async () => {
  await montar();
  const abrir = nos('Pressable').find((n) => n.props.accessibilityRole === 'link')!;
  const linha = estilo({ props: { style: (abrir.props.style as (e: object) => unknown)({ pressed: false }) } });
  expect(linha.gap).toBeGreaterThanOrEqual(8);
  const textos = abrir.findAll((n) => (n.type as unknown) === 'View')[0];
  expect(estilo(textos)).toMatchObject({ flex: 1, minWidth: 0 });
});
