import type { PecaDivulgacao } from '@academia/contracts';
import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { PecasDivulgacaoAcompanhamento } from './PecasDivulgacaoAcompanhamento';

const compartilhar = vi.hoisted(() => vi.fn(async () => undefined));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({
  cardAlt: '#fff', textPrimary: '#111', textSecondary: '#333', inputText: '#111', inputBg: '#fff', inputBorder: '#999', accentInk: '#060',
}) }));
vi.mock('expo-file-system', () => ({ File: class { uri = 'file:///cache/evolucao.svg'; write() {} delete() {} }, Paths: { cache: '/cache' } }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: compartilhar }));

const peca: PecaDivulgacao = {
  id: 'peca-uuid', criadaEm: '2026-01-01T00:00:00.000Z', revogadaEm: null,
  snapshot: { exercicio: 'Agachamento', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 25 }] },
  canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }, { nome: 'Site', estado: 'pendente', aceitoEm: null }],
};
const aprovado: PecaDivulgacao = { ...peca, canais: peca.canais.map((canal) => ({ ...canal, estado: 'aceito', aceitoEm: '2026-01-02T00:00:00.000Z' })) };
const montar = (fetchFn: typeof fetch) =>
  new PrescricoesApi('https://example.test/api/v1', async () => 'titular-token', fetchFn);
let ui: ReactTestRenderer;

async function tocar(texto: string) {
  const botao = ui.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
    node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === texto));
  expect(botao).toBeDefined();
  await act(async () => { await botao!.props.onPress(); });
}

describe('aprovação e download de peça com o cliente real', () => {
  it('envia apenas o canal explicitamente selecionado pela aluna', async () => {
    let listagens = 0;
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      const path = new URL(String(url)).pathname;
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer titular-token');
      if (path.endsWith('/aluno') && options?.method !== 'POST') { listagens += 1; return Response.json([peca]); }
      if (path.endsWith('/aceites')) {
        expect(JSON.parse(String(options?.body))).toEqual({ canais: ['Instagram'] });
        return Response.json(aprovado);
      }
      throw new Error(`Rota inesperada: ${path}`);
    });
    const api = montar(fetchFn);
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={api} papel="aluno" />); });
    expect(fetchFn).not.toHaveBeenCalled();
    await tocar('Abrir · Divulgação para minha aprovação');
    const caixas = ui.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'checkbox');
    expect(caixas.map(({ props }) => props.accessibilityState.checked)).toEqual([false, false]);
    await act(async () => { caixas[0].props.onPress(); });
    await tocar('Aprovar canais selecionados');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(listagens).toBe(2);
    await act(async () => { ui.unmount(); });
  });

  it('busca os bytes novamente e os entrega ao diálogo de salvar do sistema', async () => {
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      const path = new URL(String(url));
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer titular-token');
      if (path.pathname.endsWith('/personal')) return Response.json([aprovado]);
      if (path.pathname.endsWith('/arquivo')) {
        expect(path.searchParams.get('canal')).toBe('Instagram');
        return new Response('<svg/>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
      }
      throw new Error(`Rota inesperada: ${path.pathname}`);
    });
    const api = montar(fetchFn);
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={api} papel="personal" />); });
    await tocar('Abrir · Minhas peças de divulgação');
    await tocar('Baixar · Instagram');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.waitFor(() => expect(compartilhar).toHaveBeenCalledWith('file:///cache/evolucao.svg', expect.objectContaining({
        mimeType: 'image/svg+xml', dialogTitle: 'Salvar peça aprovada',
      })));
    });
    await tocar('Baixar · Instagram');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    await act(async () => { await vi.waitFor(() => expect(compartilhar).toHaveBeenCalledTimes(2)); });
    await act(async () => { ui.unmount(); });
  });

  it('oferece nova tentativa após falha da lista e mostra o estado vazio', async () => {
    let falhar = true;
    const fetchFn = vi.fn<typeof fetch>(async () => {
      if (falhar) { falhar = false; return new Response(null, { status: 503 }); }
      return Response.json([]);
    });
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={montar(fetchFn)} papel="personal" />); });
    await tocar('Abrir · Minhas peças de divulgação');
    expect(textos()).not.toContain('Nenhuma peça por enquanto.');
    await tocar('Tentar novamente');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(textos()).toContain('Nenhuma peça por enquanto.');
    await act(async () => { ui.unmount(); });
  });

  it('não oferece download, proposta nem aceite para peça revogada', async () => {
    const revogada: PecaDivulgacao = { ...aprovado, canais: [aprovado.canais[0], peca.canais[1]], revogadaEm: '2026-02-01T00:00:00.000Z' };
    for (const papel of ['personal', 'aluno'] as const) {
      const fetchFn = vi.fn<typeof fetch>(async () => Response.json([revogada]));
      await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={montar(fetchFn)} papel={papel} />); });
      await tocar(papel === 'aluno' ? 'Abrir · Divulgação para minha aprovação' : 'Abrir · Minhas peças de divulgação');
      expect(textos()).toContain('Autorização revogada.');
      expect(rotulosDosBotoes()).toEqual(['Fechar · ' + (papel === 'aluno' ? 'Divulgação para minha aprovação' : 'Minhas peças de divulgação'), 'Atualizar peças']);
      expect(ui.root.findAll((node) => String(node.type) === 'TextInput')).toHaveLength(0);
      await act(async () => { ui.unmount(); });
    }
  });
});

function textos() {
  return ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
}

function rotulosDosBotoes() {
  return ui.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button')
    .map((node) => node.findAll((child) => String(child.type) === 'Text')[0]?.props.children);
}
