import type { AvaliacaoCompartilhavel, PaginaItensCompartilhados } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApiError } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { CompartilhamentoItensVinculo, type ItensClient } from './CompartilhamentoItensVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const network = vi.hoisted(() => ({ listener: undefined as ((value: { isConnected?: boolean; isInternetReachable?: boolean }) => void) | undefined }));
const app = vi.hoisted(() => ({ listeners: new Set<(value: string) => void>() }));
const midia = vi.hoisted(() => ({ criados: [] as string[], apagados: [] as string[] }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  AppState: { currentState: 'active', addEventListener: (_: string, listener: (value: string) => void) => {
    app.listeners.add(listener); return { remove: () => app.listeners.delete(listener) };
  } },
  Platform: { OS: 'ios' }, StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: (listener: typeof network.listener) => { network.listener = listener!; return { remove: vi.fn() }; },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    uri: string;
    exists = true;
    constructor(_path: object, name: string) { this.uri = `cache://${name}`; midia.criados.push(this.uri); }
    create() {}
    write() {}
    delete() { midia.apagados.push(this.uri); this.exists = false; }
  },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ textPrimary: '#111111', textSecondary: '#555555', cardAlt: '#eeeeee', cardBorder: '#cccccc', error: '#aa0000', pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => chave }));

const opcoes = (): AvaliacaoCompartilhavel[] => [
  { id: 'aval-1', data: '2026-03-10', revisaoAtual: 2, revisaoCompartilhada: 1, fotos: [
    { id: 'foto-1', tipo: 'image/png', tamanho: 10, compartilhada: false },
    { id: 'foto-2', tipo: 'image/jpeg', tamanho: 20, compartilhada: true },
  ] },
  { id: 'aval-2', data: '2026-04-10', revisaoAtual: 1, revisaoCompartilhada: null, fotos: [] },
];
const compartilhados: PaginaItensCompartilhados = { itens: [
  { tipo: 'avaliacao', id: 'aval-1', concedidoEm: '2026-12-01T12:00:00Z', data: '2026-03-10', revisao: 1, formato: null, tamanho: null },
  { tipo: 'foto', id: 'foto-2', concedidoEm: '2026-12-02T12:00:00Z', data: null, revisao: null, formato: 'image/jpeg', tamanho: 20 },
], proximoCursor: null };

function cliente(extra: Partial<ItensClient> = {}): ItensClient {
  return {
    listarItensCompartilhaveis: vi.fn().mockResolvedValue({ itens: opcoes(), proximoCursor: null }),
    concederItem: vi.fn(async (_v: string, tipo: 'avaliacao' | 'foto', id: string, revisao?: number) => ({ tipo, id, compartilhado: true, revisao: revisao ?? null })),
    revogarItem: vi.fn(async (_v: string, tipo: 'avaliacao' | 'foto', id: string) => ({ tipo, id, compartilhado: false, revisao: null })),
    listarItensCompartilhados: vi.fn().mockResolvedValue(compartilhados),
    lerAvaliacaoCompartilhada: vi.fn().mockResolvedValue({
      id: 'aval-1', revisao: 1, data: '2026-03-10', objetivos: 'Ganhar força', circunferencias: [], testes: [], publicadaEm: '2026-03-10T12:00:00Z',
    }),
    abrirFotoCompartilhada: vi.fn().mockResolvedValue({ tipo: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }),
    ...extra,
  } as ItensClient;
}

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  network.listener = undefined; app.listeners.clear(); midia.criados.length = 0; midia.apagados.length = 0;
});

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
function textos() { return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children).filter((t) => typeof t === 'string'); }
function opcao(rotulo: string) { return renderer!.root.findAll((node) => node.props.accessibilityRole === 'checkbox' && node.props.accessibilityLabel === rotulo)[0]; }
function estados() {
  return Object.fromEntries(renderer!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox')
    .map((node) => [node.props.accessibilityLabel as string, node.props.accessibilityState.checked as boolean]));
}
function botao(rotulo: string) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((child) => child.props.children === rotulo));
}

async function montar(element: React.ReactElement) {
  await act(async () => { renderer = TestRenderer.create(element); await flush(); });
}

describe('CompartilhamentoItensVinculo (aluno)', () => {
  it('rotula datas e fotos de forma distinguível e altera somente o item escolhido', async () => {
    const api = cliente();
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Bia Personal" papel="aluno" />);
    const antes = estados();
    expect(antes).toEqual({
      'Avaliação de 10/03/2026 · revisão 1': true,
      'Foto 1 da avaliação de 10/03/2026': false,
      'Foto 2 da avaliação de 10/03/2026': true,
      'Avaliação de 10/04/2026 · revisão 1': false,
    });
    expect(textos()).toContainEqual(expect.stringContaining('Bia Personal'));

    await act(async () => { opcao('Foto 1 da avaliação de 10/03/2026').props.onPress(); await flush(); });
    expect(api.concederItem).toHaveBeenCalledTimes(1);
    expect(api.concederItem).toHaveBeenCalledWith('destino-1', 'foto', 'foto-1', undefined);
    expect(estados()).toEqual({ ...antes, 'Foto 1 da avaliação de 10/03/2026': true });

    await act(async () => { opcao('Foto 2 da avaliação de 10/03/2026').props.onPress(); await flush(); });
    // Revogar pede confirmação; o fundo do diálogo também contém o texto, por isso o filtro pelo papel de botão.
    expect(api.revogarItem).not.toHaveBeenCalled();
    await act(async () => {
      renderer!.root.findAllByType('Pressable').find((node) => node.props.accessibilityRole === 'button'
        && node.findAllByType('Text').some((child) => child.props.children === 'Revogar'))!.props.onPress();
      await flush();
    });
    expect(api.revogarItem).toHaveBeenCalledWith('destino-1', 'foto', 'foto-2');
    expect(estados()).toEqual({ ...antes, 'Foto 1 da avaliação de 10/03/2026': true, 'Foto 2 da avaliação de 10/03/2026': false });

    await act(async () => { opcao('Avaliação de 10/04/2026 · revisão 1').props.onPress(); await flush(); });
    expect(api.concederItem).toHaveBeenLastCalledWith('destino-1', 'avaliacao', 'aval-2', 1);
    expect(estados()['Avaliação de 10/03/2026 · revisão 1']).toBe(true);
    expect(estados()['Avaliação de 10/04/2026 · revisão 1']).toBe(true);
  });

  it('só compartilha a revisão nova por confirmação explícita e bloqueia outros itens enquanto salva', async () => {
    let concluir!: () => void;
    const api = cliente({ concederItem: vi.fn((_v: string, tipo: 'avaliacao' | 'foto', id: string, revisao?: number) => new Promise((resolve) => {
      concluir = () => resolve({ tipo, id, compartilhado: true, revisao: revisao ?? null });
    })) as unknown as ItensClient['concederItem'] });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Bia" papel="aluno" />);
    expect(textos()).toContain('Compartilhada a revisão 1. A revisão 2 ainda não foi compartilhada.');
    await act(async () => { botao('Compartilhar a revisão 2')!.props.onPress(); await flush(); });
    expect(api.concederItem).toHaveBeenCalledWith('destino-1', 'avaliacao', 'aval-1', 2);
    expect(opcao('Foto 1 da avaliação de 10/03/2026').props.accessibilityState).toMatchObject({ disabled: true });
    expect(opcao('Avaliação de 10/03/2026 · revisão 1').props.accessibilityState).toMatchObject({ busy: true });
    await act(async () => { concluir(); await flush(); });
    expect(estados()).toHaveProperty(['Avaliação de 10/03/2026 · revisão 2'], true);
    expect(textos()).not.toContain('Compartilhada a revisão 1. A revisão 2 ainda não foi compartilhada.');
  });

  it('mostra erro inline no item, recarrega quando o acesso muda e preserva o estado em falha de rede', async () => {
    const api = cliente({
      concederItem: vi.fn()
        .mockRejectedValueOnce(new TypeError('Network request failed'))
        .mockRejectedValueOnce(new VinculoAcompanhamentoApiError(409)),
    });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Bia" papel="aluno" />);
    await act(async () => { opcao('Foto 1 da avaliação de 10/03/2026').props.onPress(); await flush(); });
    expect(textos()).toContain('Não foi possível salvar este item. Tente novamente.');
    expect(estados()['Foto 1 da avaliação de 10/03/2026']).toBe(false);
    expect(api.listarItensCompartilhaveis).toHaveBeenCalledTimes(1);
    await act(async () => { opcao('Foto 1 da avaliação de 10/03/2026').props.onPress(); await flush(); });
    expect(textos()).toContain('Este item mudou ou não está mais disponível. A lista foi recarregada.');
    expect(api.listarItensCompartilhaveis).toHaveBeenCalledTimes(2);
  });

  it('pagina as opções e permite repetir uma consulta que falhou', async () => {
    const api = cliente({ listarItensCompartilhaveis: vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce({ itens: opcoes().slice(0, 1), proximoCursor: 'c1' })
      .mockResolvedValueOnce({ itens: opcoes().slice(1), proximoCursor: null }) });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Bia" papel="aluno" />);
    expect(textos()).toContain('Não foi possível consultar. Tente novamente com conexão.');
    await act(async () => { botao('Atualizar lista')!.props.onPress(); await flush(); });
    await act(async () => { botao('Carregar mais')!.props.onPress(); await flush(); });
    expect(api.listarItensCompartilhaveis).toHaveBeenLastCalledWith('destino-1', 'c1');
    expect(Object.keys(estados())).toHaveLength(4);
  });
});

describe('CompartilhamentoItensVinculo (personal)', () => {
  it('abre só a revisão concedida e a foto pelo endpoint do destinatário, descartando tudo ao trocar de conta', async () => {
    const api = cliente();
    await montar(<CompartilhamentoItensVinculo key="conta-a" api={api} vinculoId="destino-1" nome="Ana" papel="personal" />);
    expect(api.listarItensCompartilhados).toHaveBeenCalledWith('destino-1', undefined);
    await act(async () => { botao('Ver · Avaliação de 10/03/2026 · revisão 1')!.props.onPress(); await flush(); });
    expect(api.lerAvaliacaoCompartilhada).toHaveBeenCalledWith('destino-1', 'aval-1');
    expect(textos()).toContain('Ganhar força');

    await act(async () => { botao('Foto compartilhada em 02/12/2026')!.props.onPress(); await flush(); });
    expect(api.abrirFotoCompartilhada).toHaveBeenCalledWith('destino-1', 'foto-2');
    expect(renderer!.root.findAllByType('Image')).toHaveLength(1);
    expect(midia.criados).toHaveLength(1);

    const outraConta = cliente({ listarItensCompartilhados: vi.fn(() => new Promise<PaginaItensCompartilhados>(() => {})) });
    await act(async () => {
      renderer!.update(<CompartilhamentoItensVinculo key="conta-b" api={outraConta} vinculoId="destino-1" nome="Ana" papel="personal" />);
      await flush();
    });
    expect(midia.apagados).toEqual(midia.criados);
    expect(renderer!.root.findAllByType('Image')).toHaveLength(0);
    expect(textos()).not.toContain('Ganhar força');
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
  });

  it('limpa os itens sem conexão, em segundo plano e quando o acesso é revogado, e reconsulta ao reconectar', async () => {
    const api = cliente({ lerAvaliacaoCompartilhada: vi.fn().mockRejectedValue(new VinculoAcompanhamentoApiError(404)) });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Ana" papel="personal" />);
    await act(async () => { network.listener?.({ isConnected: false, isInternetReachable: false }); await flush(); });
    expect(textos()).toContain('Sem conexão. Os itens compartilhados foram removidos desta tela.');
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
    await act(async () => { network.listener?.({ isConnected: true, isInternetReachable: true }); await flush(); });
    expect(api.listarItensCompartilhados).toHaveBeenCalledTimes(2);
    expect(botao('Foto compartilhada em 02/12/2026')).toBeDefined();

    await act(async () => { for (const ouvir of app.listeners) ouvir('background'); await flush(); });
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
    await act(async () => { for (const ouvir of app.listeners) ouvir('active'); await flush(); });
    expect(api.listarItensCompartilhados).toHaveBeenCalledTimes(3);

    await act(async () => { botao('Ver · Avaliação de 10/03/2026 · revisão 1')!.props.onPress(); await flush(); });
    expect(textos()).toContain('O acesso a este item ou ao vínculo não está mais ativo. Os resultados foram removidos.');
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
  });

  it('descarta a avaliação também em falha de rede, mas com a mensagem de conexão e não a de acesso', async () => {
    const api = cliente({ lerAvaliacaoCompartilhada: vi.fn().mockRejectedValue(new TypeError('Network request failed')) });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Ana" papel="personal" />);
    await act(async () => { botao('Ver · Avaliação de 10/03/2026 · revisão 1')!.props.onPress(); await flush(); });
    expect(textos()).toContain('Não foi possível consultar. Tente novamente com conexão.');
    expect(textos()).not.toContain('O acesso a este item ou ao vínculo não está mais ativo. Os resultados foram removidos.');
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
    await act(async () => { botao('Atualizar lista')!.props.onPress(); await flush(); });
    expect(api.listarItensCompartilhados).toHaveBeenCalledTimes(2);
    expect(textos()).not.toContain('Não foi possível consultar. Tente novamente com conexão.');
    expect(botao('Foto compartilhada em 02/12/2026')).toBeDefined();
  });

  it('remove a lista quando a foto copiada foi revogada antes da abertura', async () => {
    const api = cliente({ abrirFotoCompartilhada: vi.fn().mockRejectedValue(new VinculoAcompanhamentoApiError(404)) });
    await montar(<CompartilhamentoItensVinculo api={api} vinculoId="destino-1" nome="Ana" papel="personal" />);
    await act(async () => { botao('Foto compartilhada em 02/12/2026')!.props.onPress(); await flush(); });
    expect(textos()).toContain('O acesso a este item ou ao vínculo não está mais ativo. Os resultados foram removidos.');
    expect(midia.criados).toHaveLength(0);
    expect(botao('Ver · Avaliação de 10/03/2026 · revisão 1')).toBeUndefined();
  });
});
