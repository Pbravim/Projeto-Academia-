import type { AvaliacaoCompartilhavel } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { CompartilhamentoItensVinculo } from './CompartilhamentoItensVinculo';

/** #294 (sobras do #298): revogar pede confirmação, e o "só para leitura" só é esquecido ao reconsultar a lista. */
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
const app = vi.hoisted(() => ({ ouvintes: new Set<(estado: string) => void>() }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  AppState: { currentState: 'active', addEventListener: (_: string, ouvinte: (estado: string) => void) => {
    app.ouvintes.add(ouvinte); return { remove: () => app.ouvintes.delete(ouvinte) };
  } },
  Platform: { OS: 'android' }, StyleSheet: { create: (estilos: unknown) => estilos, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const avaliacoes: AvaliacaoCompartilhavel[] = [
  { id: 'aval-1', data: '2026-03-10', revisaoAtual: 1, revisaoCompartilhada: 1, fotos: [
    { id: 'foto-1', tipo: 'image/png', tamanho: 10, compartilhada: false },
    { id: 'foto-2', tipo: 'image/jpeg', tamanho: 20, compartilhada: true },
  ] },
];
const somenteLeitura = () => Response.json({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: 'x' }, { status: 403 });

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

const conteudo = (props: { children?: unknown }) => [props.children].flat().join('');
const textos = () => ui!.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => conteudo(props));
const pressionaveis = () => ui!.root.findAll((node) => String(node.type) === 'Pressable');
const caixas = () => pressionaveis().filter(({ props }) => props.accessibilityRole === 'checkbox');
/** Ordem da tela: avaliação, foto 1, foto 2. */
const marcadas = () => caixas().map(({ props }) => props.accessibilityState.checked as boolean);
const desabilitadas = () => caixas().map(({ props }) => Boolean(props.disabled));
const alertas = () => ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert').map(({ props }) => conteudo(props));
// O fundo e o cartão do diálogo também são `Pressable` (com `accessible={false}`) e contêm os textos dos botões.
const botao = (rotulo: string) => pressionaveis().find((node) => node.props.accessible !== false &&
  node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => conteudo(props) === rotulo));
const dialogoAberto = () => ui!.root.findAll((node) => String(node.type) === 'Modal' && node.props.visible === true).length > 0;
const tocar = async (rotulo: string) => { await act(async () => { await botao(rotulo)!.props.onPress(); }); };
const tocarCaixa = async (indice: number) => { await act(async () => { await caixas()[indice].props.onPress(); }); };
const mudarEstadoDoApp = async (estado: string) => { await act(async () => { app.ouvintes.forEach((ouvinte) => ouvinte(estado)); }); };

describe.each([
  ['pt-BR', {
    somenteLeitura: 'Este acompanhamento está somente para leitura no momento. Não é possível compartilhar novos itens.',
    revogar: 'Revogar', cancelar: 'Cancelar', semVolta: 'Não será possível compartilhar de novo no momento.',
    mais: 'Carregar mais', item: 'Foto 2 da avaliação de 10/03/2026', atualizar: 'Atualizar lista',
    erroItem: 'Não foi possível salvar este item. Tente novamente.',
  }],
  ['en-US', {
    somenteLeitura: 'This coaching relationship is read-only right now. New items cannot be shared.',
    revogar: 'Revoke', cancelar: 'Cancel', semVolta: 'You will not be able to share it again for now.',
    mais: 'Load more', item: 'Photo 2 from the assessment of 3/10/2026', atualizar: 'Refresh list',
    erroItem: 'Could not save this item. Try again.',
  }],
] as const)('revogar avaliação ou foto (%s)', (locale, texto) => {
  async function montar(proximoCursor: string | null = null, gravacao?: () => Promise<Response>) {
    idioma.atual = locale;
    const chamadas: string[] = [];
    let bloqueado = true;
    const fetchFn = vi.fn<typeof fetch>(async (url, opcoes) => {
      const metodo = opcoes?.method ?? 'GET';
      const [tipo, id] = new URL(String(url)).pathname.split('/').slice(-2);
      chamadas.push(metodo === 'GET' ? 'GET' : `${metodo} ${tipo}/${id}`);
      // A página seguinte vem vazia; reconsultar desde o começo devolve os mesmos itens.
      if (metodo === 'GET') return Response.json({ itens: String(url).includes('cursor-2') ? [] : avaliacoes, proximoCursor });
      if (gravacao) return gravacao();
      if (metodo === 'PUT') {
        if (bloqueado) return somenteLeitura();
        return Response.json({ tipo, id, compartilhado: true, revisao: null });
      }
      return Response.json({ tipo, id, compartilhado: false, revisao: null });
    });
    const api = new VinculoAcompanhamentoApi('https://example.test/api/v1', async () => 'token', fetchFn);
    await act(async () => { ui = TestRenderer.create(<CompartilhamentoItensVinculo api={api} vinculoId="vinculo-1" nome="Carla" papel="aluno" />); });
    return { chamadas, normalizar: () => { bloqueado = false; } };
  }

  it('tocar num item compartilhado só pergunta; cancelar mantém o compartilhamento', async () => {
    const { chamadas } = await montar();

    await tocarCaixa(2);

    expect(dialogoAberto()).toBe(true);
    expect(textos().some((linha) => linha.includes(texto.item) && linha.includes('Carla'))).toBe(true);
    expect(textos().some((linha) => linha.includes(texto.semVolta))).toBe(false);
    await tocar(texto.cancelar);
    expect(dialogoAberto()).toBe(false);
    expect(marcadas()).toEqual([true, false, true]);
    expect(chamadas).toEqual(['GET']);
  });

  it('confirmar revoga o item escolhido', async () => {
    const { chamadas } = await montar();

    await tocarCaixa(0);
    await tocar(texto.revogar);

    expect(dialogoAberto()).toBe(false);
    expect(chamadas).toEqual(['GET', 'DELETE avaliacao/aval-1']);
    expect(marcadas()).toEqual([false, false, true]);
  });

  it('só para leitura: a confirmação avisa, e revogar não reabilita compartilhar nem apaga o aviso', async () => {
    const { chamadas } = await montar();
    await tocarCaixa(1);

    await tocarCaixa(2);
    expect(textos().some((linha) => linha.includes(texto.semVolta))).toBe(true);
    await tocar(texto.revogar);

    expect(chamadas.at(-1)).toBe('DELETE foto/foto-2');
    expect(marcadas()).toEqual([true, false, false]);
    expect(alertas()).toEqual([texto.somenteLeitura]);
    expect(desabilitadas()).toEqual([false, true, true]);
  });

  it('reconsultar a lista esquece o só para leitura', async () => {
    await montar('cursor-2');
    await tocarCaixa(1);
    expect(desabilitadas()).toEqual([false, true, false]);

    await tocar(texto.mais);

    expect(alertas()).toEqual([]);
    expect(desabilitadas()).toEqual([false, false, false]);
  });

  it('com o vínculo normalizado, a tentativa depois de reconsultar funciona', async () => {
    const mundo = await montar('cursor-2');
    await tocarCaixa(1);
    mundo.normalizar();

    await tocar(texto.mais);
    expect(desabilitadas()[1]).toBe(false);
    await tocarCaixa(1);

    expect(marcadas()).toEqual([true, true, true]);
    expect(alertas()).toEqual([]);
  });

  it('voltar ao app reconsulta a lista e esquece o só para leitura, sem botão de atualizar', async () => {
    const { chamadas } = await montar();
    await tocarCaixa(1);
    expect(botao(texto.atualizar)).toBeUndefined();

    await mudarEstadoDoApp('background');
    expect(chamadas).toEqual(['GET', 'PUT foto/foto-1']);
    await mudarEstadoDoApp('active');

    expect(chamadas).toEqual(['GET', 'PUT foto/foto-1', 'GET']);
    expect(alertas()).toEqual([]);
    expect(desabilitadas()).toEqual([false, false, false]);

    // Vínculo ainda bloqueado: a tentativa seguinte mostra o aviso de novo.
    await tocarCaixa(1);
    expect(alertas()).toEqual([texto.somenteLeitura]);
  });

  it('voltar ao app durante uma gravação não reconsulta', async () => {
    let responder!: (resposta: Response) => void;
    const { chamadas } = await montar(null, () => new Promise<Response>((resolve) => { responder = resolve; }));
    await tocarCaixa(1);

    await mudarEstadoDoApp('active');

    expect(chamadas).toEqual(['GET', 'PUT foto/foto-1']);
    await act(async () => { responder(Response.json({ tipo: 'foto', id: 'foto-1', compartilhado: true, revisao: null })); });
    expect(marcadas()).toEqual([true, true, true]);
  });

  it('toque duplo em revogar envia um pedido só', async () => {
    const { chamadas } = await montar();
    await tocarCaixa(2);
    const confirmar = botao(texto.revogar)!.props.onPress as () => void;

    await act(async () => { confirmar(); confirmar(); });

    expect(chamadas).toEqual(['GET', 'DELETE foto/foto-2']);
    expect(marcadas()).toEqual([true, false, false]);
  });

  it('falha ao revogar fecha o diálogo e mostra o erro no item', async () => {
    const { chamadas } = await montar(null, async () => Response.json({ statusCode: 500, message: 'x' }, { status: 500 }));
    await tocarCaixa(2);

    await tocar(texto.revogar);

    expect(chamadas).toEqual(['GET', 'DELETE foto/foto-2']);
    expect(dialogoAberto()).toBe(false);
    expect(alertas()).toEqual([texto.erroItem]);
    expect(marcadas()).toEqual([true, false, true]);
    expect(desabilitadas()).toEqual([false, false, false]);
  });
});
