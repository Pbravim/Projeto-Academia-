import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';

import { AvaliacoesVinculo } from './AvaliacoesVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const app = vi.hoisted(() => ({ ouvintes: [] as ((estado: string) => void)[] }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'), Modal: host('Modal'),
  AppState: { addEventListener: (_: string, ouvinte: (estado: string) => void) => {
    app.ouvintes.push(ouvinte);
    return { remove: () => { app.ouvintes = app.ouvintes.filter((item) => item !== ouvinte); } };
  } },
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: 'vinculo-1', data: '2026-11-25',
  publicadaEm: '2026-11-25T14:00:00Z', revisao: 1, objetivos: 'Ganhar força',
};

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  app.ouvintes = [];
});

function cliente(parcial: Partial<AvaliacoesClient>) {
  return {
    listar: vi.fn().mockResolvedValue([publicada]), salvar: vi.fn(), publicar: vi.fn(), corrigir: vi.fn(),
    historico: vi.fn(), marcarVista: vi.fn(), anexarFoto: vi.fn(), abrirFoto: vi.fn(), ...parcial,
  } as unknown as AvaliacoesClient;
}

function rotulos() {
  return renderer!.root.findAllByType('Pressable').flatMap((node) => node.findAllByType('Text').map((text) => String(text.props.children)));
}
function textos() {
  return renderer!.root.findAllByType('Text').map((node) => [node.props.children].flat().join(''));
}
function botao(rotulo: string | RegExp) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((text) =>
    typeof rotulo === 'string' ? text.props.children === rotulo : rotulo.test(String(text.props.children))));
}
async function tocar(rotulo: string | RegExp) {
  const alvo = botao(rotulo);
  expect(alvo, String(rotulo)).toBeDefined();
  await act(async () => { await alvo!.props.onPress(); });
}
async function abrir(api: AvaliacoesClient, papel: 'aluno' | 'personal') {
  await act(async () => { renderer = TestRenderer.create(<AvaliacoesVinculo api={api} vinculoId="vinculo-1" papel={papel} />); });
  await tocar(papel === 'personal' ? 'Avaliações' : 'Avaliações publicadas');
}
async function voltarAoApp() {
  await act(async () => { app.ouvintes.forEach((ouvinte) => ouvinte('active')); });
}

describe('AvaliacoesVinculo: ramos de atualização e histórico', () => {
  it('mantém a lista quando a atualização falha e consulta de novo ao repetir', async () => {
    const api = cliente({ listar: vi.fn().mockResolvedValueOnce([publicada]).mockRejectedValueOnce(new Error('rede')).mockResolvedValue([publicada]) });
    await abrir(api, 'personal');
    await voltarAoApp();
    expect(textos()).toContain('Não foi possível consultar as avaliações.');
    expect(botao(/^Avaliação · /)).toBeDefined();
    await tocar('Tentar novamente');
    expect(api.listar).toHaveBeenCalledTimes(3);
    expect(textos()).not.toContain('Não foi possível consultar as avaliações.');
  });

  it('oferece repetir a consulta sem sair da edição quando a atualização falha', async () => {
    const api = cliente({ listar: vi.fn().mockResolvedValueOnce([publicada]).mockRejectedValueOnce(new Error('rede')).mockResolvedValue([publicada]) });
    await abrir(api, 'personal');
    await tocar('Nova avaliação');
    await voltarAoApp();
    expect(textos()).toContain('Não foi possível consultar as avaliações.');
    await tocar('Tentar novamente');
    expect(api.listar).toHaveBeenCalledTimes(3);
    expect(rotulos()).not.toContain('Nova avaliação');
  });

  it('avisa quando as versões anteriores não carregam', async () => {
    const api = cliente({ historico: vi.fn().mockRejectedValue(new Error('rede')) });
    await abrir(api, 'personal');
    await tocar(/^Avaliação · /);
    await tocar('Ver versões anteriores');
    expect(api.historico).toHaveBeenCalledWith('vinculo-1', 'personal', 'avaliacao-1');
    expect(textos()).toContain('Não foi possível carregar as versões anteriores.');
  });

  it('não volta a marcar como corrigida a revisão já lida quando a lista é atualizada', async () => {
    const corrigida = { ...publicada, revisao: 2, correcaoNaoVista: true };
    const api = cliente({ listar: vi.fn().mockResolvedValue([corrigida]), marcarVista: vi.fn().mockResolvedValue(undefined) });
    await abrir(api, 'aluno');
    expect(botao(/Avaliação corrigida$/)).toBeDefined();
    await tocar(/^Avaliação · /);
    expect(api.marcarVista).toHaveBeenCalledWith('vinculo-1', 'avaliacao-1', 2);
    expect(botao(/Avaliação corrigida$/)).toBeUndefined();
    await voltarAoApp();
    expect(api.listar).toHaveBeenCalledTimes(2);
    expect(botao(/Avaliação corrigida$/)).toBeUndefined();
  });
});
