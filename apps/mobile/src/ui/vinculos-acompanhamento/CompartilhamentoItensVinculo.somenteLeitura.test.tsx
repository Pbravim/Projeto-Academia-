import type { AvaliacaoCompartilhavel } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { CompartilhamentoItensVinculo } from './CompartilhamentoItensVinculo';

/** #294: no acompanhamento só para leitura o servidor recusa ao aluno compartilhar um item novo; revogar segue liberado. */
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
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

const rota = '/vinculos-acompanhamento/aluno/vinculo-1/compartilhamentos/itens';
const avaliacoes: AvaliacaoCompartilhavel[] = [
  { id: 'aval-1', data: '2026-03-10', revisaoAtual: 2, revisaoCompartilhada: 1, fotos: [
    { id: 'foto-1', tipo: 'image/png', tamanho: 10, compartilhada: false },
    { id: 'foto-2', tipo: 'image/jpeg', tamanho: 20, compartilhada: true },
  ] },
  { id: 'aval-2', data: '2026-04-10', revisaoAtual: 1, revisaoCompartilhada: null, fotos: [] },
];
const somenteLeitura = () => Response.json({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: 'x' }, { status: 403 });
const outraRecusa = () => Response.json({ statusCode: 403, message: 'Forbidden' }, { status: 403 });

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

const textoDe = (props: { children?: unknown }) => [props.children].flat().join('');
const pressionaveis = () => ui!.root.findAll((node) => String(node.type) === 'Pressable');
const caixas = () => pressionaveis().filter(({ props }) => props.accessibilityRole === 'checkbox');
/** Ordem da tela: avaliação 1, foto 1, foto 2, avaliação 2. */
const marcadas = () => caixas().map(({ props }) => props.accessibilityState.checked as boolean);
const desabilitadas = () => caixas().map(({ props }) => Boolean(props.disabled));
const alertas = () => ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert').map(({ props }) => textoDe(props));
const botao = (rotulo: string) => pressionaveis().find((node) =>
  node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => textoDe(props) === rotulo));
const tocarCaixa = async (indice: number) => { await act(async () => { await caixas()[indice].props.onPress(); }); };

describe.each([
  ['pt-BR', {
    somenteLeitura: 'Este acompanhamento está somente para leitura no momento. Não é possível compartilhar novos itens.',
    mudou: 'Este item mudou ou não está mais disponível. A lista foi recarregada.', atual: 'Compartilhar a revisão 2', atualizar: 'Atualizar lista', revogar: 'Revogar',
  }],
  ['en-US', {
    somenteLeitura: 'This coaching relationship is read-only right now. New items cannot be shared.',
    mudou: 'This item changed or is no longer available. The list was refreshed.', atual: 'Share revision 2', atualizar: 'Refresh list', revogar: 'Revoke',
  }],
] as const)('compartilhar avaliação ou foto em acompanhamento só para leitura (%s)', (locale, texto) => {
  async function montar(conceder: () => Response) {
    idioma.atual = locale;
    const chamadas: string[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (url, opcoes) => {
      const metodo = opcoes?.method ?? 'GET';
      const caminho = new URL(String(url)).pathname.replace('/api/v1', '');
      chamadas.push(`${metodo} ${caminho.replace(rota, '')}`);
      if (metodo === 'GET') return Response.json({ itens: avaliacoes, proximoCursor: null });
      if (metodo === 'PUT') return conceder();
      const [tipo, id] = caminho.split('/').slice(-2);
      return Response.json({ tipo, id, compartilhado: false, revisao: null });
    });
    const api = new VinculoAcompanhamentoApi('https://example.test/api/v1', async () => 'token', fetchFn);
    await act(async () => { ui = TestRenderer.create(<CompartilhamentoItensVinculo api={api} vinculoId="vinculo-1" nome="Carla" papel="aluno" />); });
    return chamadas;
  }

  it.each([['foto', 1, '/foto/foto-1'], ['avaliação', 3, '/avaliacao/aval-2']] as const)(
    'recusa de %s: diz o motivo neutro, o item segue não compartilhado e não há o que repetir', async (_tipo, indice, caminho) => {
      const chamadas = await montar(somenteLeitura);
      const antes = marcadas();

      await tocarCaixa(indice);

      expect(alertas()).toEqual([texto.somenteLeitura]);
      expect(marcadas()).toEqual(antes);
      expect(marcadas()[indice]).toBe(false);
      // Só os itens ainda não compartilhados ficam indisponíveis; os compartilhados ainda podem ser revogados.
      expect(desabilitadas()).toEqual(antes.map((marcada) => !marcada));
      expect(botao(texto.atualizar)).toBeUndefined();
      expect(chamadas).toEqual(['GET ', `PUT ${caminho}`]);
    });

  it('recusa da revisão nova: a revisão já compartilhada continua valendo', async () => {
    await montar(somenteLeitura);
    await act(async () => { await botao(texto.atual)!.props.onPress(); });
    expect(alertas()).toEqual([texto.somenteLeitura]);
    expect(marcadas()).toEqual([true, false, true, false]);
    expect(botao(texto.atual)!.props.disabled).toBe(true);
  });

  it('depois da recusa, revogar um item compartilhado funciona', async () => {
    const chamadas = await montar(somenteLeitura);
    await tocarCaixa(1);
    await tocarCaixa(2);
    // Revogar pede confirmação; o fundo do diálogo também contém o texto, por isso o filtro pelo papel de botão.
    await act(async () => {
      await pressionaveis().find((node) => node.props.accessibilityRole === 'button'
        && node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => textoDe(props) === texto.revogar))!.props.onPress();
    });
    expect(chamadas.at(-1)).toBe('DELETE /foto/foto-2');
    expect(marcadas()).toEqual([true, false, false, false]);
    // O vínculo segue só para leitura: o aviso permanece depois de revogar.
    expect(alertas()).toEqual([texto.somenteLeitura]);
  });

  it('outra recusa segue com o aviso de item alterado e a lista recarregada', async () => {
    const chamadas = await montar(outraRecusa);
    await tocarCaixa(1);
    expect(alertas()).toEqual([texto.mudou]);
    expect(chamadas.filter((chamada) => chamada === 'GET ')).toHaveLength(2);
    expect(desabilitadas()).toEqual([false, false, false, false]);
  });

  it('vínculo normal continua compartilhando', async () => {
    await montar(() => Response.json({ tipo: 'foto', id: 'foto-1', compartilhado: true, revisao: null }));
    await tocarCaixa(1);
    expect(marcadas()).toEqual([true, true, true, false]);
    expect(alertas()).toEqual([]);
  });
});
