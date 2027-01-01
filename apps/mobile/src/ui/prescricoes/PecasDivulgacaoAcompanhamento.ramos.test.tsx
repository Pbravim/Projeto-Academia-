import type { PecaDivulgacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PecasDivulgacaoAcompanhamento, type PecasDivulgacaoClient } from './PecasDivulgacaoAcompanhamento';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const peca: PecaDivulgacao = {
  id: 'peca-1', criadaEm: '2026-01-01T00:00:00.000Z', revogadaEm: null,
  snapshot: { exercicio: 'Agachamento', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 25 }] },
  canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }],
};
let ui: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
});

function cliente(parcial: Partial<PecasDivulgacaoClient>) {
  return {
    listarPecasDivulgacao: vi.fn().mockResolvedValue([peca]), aprovarCanaisPeca: vi.fn(), baixarPecaDivulgacao: vi.fn(),
    criarPecaDivulgacao: vi.fn(), proporCanaisPeca: vi.fn(), revogarPecaDivulgacao: vi.fn(), ...parcial,
  } as unknown as PecasDivulgacaoClient;
}
function botao(texto: string) {
  return ui!.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
    node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === texto));
}
async function tocar(texto: string) {
  const alvo = botao(texto);
  expect(alvo, texto).toBeDefined();
  await act(async () => { await alvo!.props.onPress(); });
}
function textos() {
  return ui!.root.findAll((node) => String(node.type) === 'Text').flatMap(({ props }) => props.children);
}
async function abrir(api: PecasDivulgacaoClient, papel: 'aluno' | 'personal') {
  await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={api} papel={papel} />); });
  await tocar(papel === 'aluno' ? 'Abrir · Divulgação para minha aprovação' : 'Abrir · Minhas peças de divulgação');
}

describe('PecasDivulgacaoAcompanhamento: ramos de falha e proposta', () => {
  it('oferece tentar de novo quando a lista falha e mostra as peças na nova consulta', async () => {
    const api = cliente({ listarPecasDivulgacao: vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue([peca]) });
    await abrir(api, 'aluno');
    await tocar('Tentar novamente');
    expect(api.listarPecasDivulgacao).toHaveBeenCalledTimes(2);
    expect(textos()).toContain('Agachamento');
  });

  it('consulta de novo ao tocar em atualizar depois de carregar', async () => {
    const api = cliente({});
    await abrir(api, 'personal');
    await tocar('Atualizar peças');
    expect(api.listarPecasDivulgacao).toHaveBeenCalledTimes(2);
  });

  it('avisa com alerta quando o aceite falha e mantém a seleção', async () => {
    const api = cliente({ aprovarCanaisPeca: vi.fn().mockRejectedValue(new Error('rede')) });
    await abrir(api, 'aluno');
    const caixa = ui!.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'checkbox')[0];
    await act(async () => { caixa.props.onPress(); });
    await tocar('Aprovar canais selecionados');
    expect(api.aprovarCanaisPeca).toHaveBeenCalledWith('peca-1', { canais: ['Instagram'] });
    const alerta = ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert');
    expect(alerta.map(({ props }) => props.children)).toEqual(['Não foi possível salvar. Tente novamente.']);
    expect(botao('Aprovar canais selecionados')?.props.disabled).toBe(false);
  });

  it('envia a proposta de canais sem espaços nem itens vazios e recarrega', async () => {
    const api = cliente({ proporCanaisPeca: vi.fn().mockResolvedValue(undefined) });
    await abrir(api, 'personal');
    const campo = ui!.root.findAll((node) => String(node.type) === 'TextInput')[0];
    await act(async () => { campo.props.onChangeText(' TikTok , ,Blog '); });
    await tocar('Enviar proposta de canal');
    expect(api.proporCanaisPeca).toHaveBeenCalledWith('peca-1', ['TikTok', 'Blog']);
    expect(textos()).toContain('Nova proposta de canal enviada.');
    expect(api.listarPecasDivulgacao).toHaveBeenCalledTimes(2);
    expect(ui!.root.findAll((node) => String(node.type) === 'TextInput')[0].props.value).toBe('');
  });

  it('avisa quando a proposta falha e preserva o texto digitado', async () => {
    const api = cliente({ proporCanaisPeca: vi.fn().mockRejectedValue(new Error('rede')) });
    await abrir(api, 'personal');
    await act(async () => { ui!.root.findAll((node) => String(node.type) === 'TextInput')[0].props.onChangeText('TikTok'); });
    await tocar('Enviar proposta de canal');
    expect(textos()).toContain('Não foi possível enviar. Tente novamente.');
    expect(ui!.root.findAll((node) => String(node.type) === 'TextInput')[0].props.value).toBe('TikTok');
  });
});
