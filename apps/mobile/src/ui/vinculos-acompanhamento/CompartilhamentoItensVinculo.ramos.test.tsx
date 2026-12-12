import type { PaginaItensCompartilhados } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CompartilhamentoItensVinculo, type ItensClient } from './CompartilhamentoItensVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const rede = vi.hoisted(() => ({ inicial: undefined as (() => Promise<{ isConnected?: boolean; isInternetReachable?: boolean }>) | undefined }));
const idioma = vi.hoisted(() => ({ locale: 'pt-BR' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
  Platform: { OS: 'ios' }, StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(() => rede.inicial?.() ?? Promise.resolve({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: () => ({ remove: vi.fn() }),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.locale }));

const foto = (id: string) => ({ tipo: 'foto' as const, id, concedidoEm: '2026-12-02T12:00:00Z', data: null, revisao: null, formato: 'image/jpeg' as const, tamanho: 20 });
const pagina = (ids: string[], proximoCursor: string | null = null): PaginaItensCompartilhados => ({ itens: ids.map(foto), proximoCursor });

function cliente(extra: Partial<ItensClient> = {}): ItensClient {
  return {
    listarItensCompartilhaveis: vi.fn().mockResolvedValue({ itens: [], proximoCursor: null }),
    concederItem: vi.fn(), revogarItem: vi.fn(),
    listarItensCompartilhados: vi.fn().mockResolvedValue(pagina([])),
    lerAvaliacaoCompartilhada: vi.fn(), abrirFotoCompartilhada: vi.fn(),
    ...extra,
  } as ItensClient;
}

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  rede.inicial = undefined; idioma.locale = 'pt-BR';
});

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
function textos() { return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children).filter((t) => typeof t === 'string'); }
function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((child) => child.props.children === label));
}
async function montar(api: ItensClient, papel: 'aluno' | 'personal' = 'personal') {
  await act(async () => {
    renderer = TestRenderer.create(<CompartilhamentoItensVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel={papel} />);
    await flush();
  });
}

describe('CompartilhamentoItensVinculo: ramos da lista do personal', () => {
  it('mostra erro de rede (não de acesso) quando a consulta falha', async () => {
    await montar(cliente({ listarItensCompartilhados: vi.fn().mockRejectedValue(new Error('rede')) }));
    expect(textos()).toContain('Não foi possível consultar. Tente novamente com conexão.');
  });

  it('fica offline quando o estado da rede não pode ser lido', async () => {
    rede.inicial = () => Promise.reject(new Error('sem módulo'));
    const api = cliente();
    await montar(api);
    expect(textos()).toContain('Sem conexão. Os itens compartilhados foram removidos desta tela.');
    expect(api.listarItensCompartilhados).not.toHaveBeenCalled();
  });

  it('carrega a página seguinte e acrescenta os itens', async () => {
    const api = cliente({ listarItensCompartilhados: vi.fn()
      .mockResolvedValueOnce(pagina(['foto-1'], 'cursor-2'))
      .mockResolvedValueOnce(pagina(['foto-2'])) });
    await montar(api);
    await act(async () => { botao('Carregar mais')!.props.onPress(); await flush(); });
    expect(api.listarItensCompartilhados).toHaveBeenLastCalledWith('vinculo-1', 'cursor-2');
    expect(renderer!.root.findAllByType('Modal')).toHaveLength(2);
    expect(botao('Carregar mais')).toBeUndefined();
  });

  it('usa os textos em inglês fora do pt-BR', async () => {
    idioma.locale = 'en-US';
    await montar(cliente());
    expect(textos()).toContain('Items shared with you');
  });
});

describe('CompartilhamentoItensVinculo: ramos do aluno', () => {
  it('avisa em inglês da revisão desatualizada e escurece a opção pressionada', async () => {
    idioma.locale = 'en-US';
    const avaliacao = { id: 'aval-1', data: '2026-03-10', revisaoAtual: 2, revisaoCompartilhada: 1, fotos: [] };
    await montar(cliente({ listarItensCompartilhaveis: vi.fn().mockResolvedValue({ itens: [avaliacao], proximoCursor: null }) }), 'aluno');
    expect(textos()).toContain('Revision 1 is shared. Revision 2 is not shared yet.');
    expect(botao('Share revision 2')).toBeDefined();
    const opcao = renderer!.root.findAllByType('Pressable').find((node) => node.props.accessibilityRole === 'checkbox')!;
    const estilo = (opcao.props.style as (estado: { pressed: boolean }) => unknown[])({ pressed: true });
    expect(estilo).toContainEqual({ opacity: 0.7 });
  });
});
