import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const conta = vi.hoisted(() => ({ authenticated: true, email: 'aluna@example.test' }));
const midia = vi.hoisted(() => ({ criados: [] as string[], apagados: [] as string[] }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Platform: { OS: 'ios' }, AccessibilityInfo: { announceForAccessibility: vi.fn() },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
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
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));
vi.mock('../perfil/hooks/useBackupSync', () => ({ useBackupSync: () => conta }));

const baseUrl = 'https://academia.example.test/api/v1';
const comoAluno: RegistroVinculoAcompanhamento = {
  id: 'destino-aluno', nome: 'Bia Personal', papel: 'aluno', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const comoPersonal: RegistroVinculoAcompanhamento = { ...comoAluno, id: 'destino-personal', nome: 'Caio Aluno', papel: 'personal' };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function servidorDaContaA(): typeof fetch {
  return vi.fn<typeof fetch>(async (url) => {
    const caminho = String(url).replace(`${baseUrl}/vinculos-acompanhamento`, '');
    if (caminho === '/aluno') return json([comoAluno]);
    if (caminho === '/personal') return json([comoPersonal]);
    if (caminho.endsWith('/compartilhamentos/sessoes')) return new Response(null, { status: 204 });
    if (caminho === '/aluno/destino-aluno/compartilhamentos/itens') {
      return json({ itens: [{ id: 'aval-1', data: '2026-03-10', revisaoAtual: 1, revisaoCompartilhada: null,
        fotos: [{ id: 'foto-1', tipo: 'image/png', tamanho: 3, compartilhada: true }] }], proximoCursor: null });
    }
    if (caminho === '/personal/destino-personal/compartilhamentos/itens') {
      return json({ itens: [{ tipo: 'foto', id: 'foto-9', concedidoEm: '2026-12-02T12:00:00Z', data: null, revisao: null,
        formato: 'image/png', tamanho: 3 }], proximoCursor: null });
    }
    if (caminho === '/personal/destino-personal/compartilhamentos/itens/fotos/foto-9') {
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    return new Response(null, { status: 404 });
  });
}

let renderer: ReactTestRenderer | undefined;
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

async function render(fetchFn: typeof fetch, token: string) {
  const backup = {
    vinculos: new VinculoAcompanhamentoApi(baseUrl, async () => token, fetchFn),
    emailVerification: { status: vi.fn().mockResolvedValue({ email: conta.email, state: 'verified', retryAt: null }), request: vi.fn(), confirm: vi.fn() },
    session: {} as never, syncNow: vi.fn(), restore: vi.fn(),
  };
  await act(async () => {
    const tela = <BackupSyncSection backup={backup} />;
    if (renderer) renderer.update(tela); else renderer = TestRenderer.create(tela);
    await flush();
  });
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((t) => t.props.children === label));
}
function opcoes() { return renderer!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox'); }

afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  conta.email = 'aluna@example.test'; midia.criados.length = 0; midia.apagados.length = 0;
});

describe('Compartilhamento por item ao trocar de conta', () => {
  it('descarta opções, itens recebidos e o arquivo temporário da foto da conta anterior', async () => {
    const contaA = servidorDaContaA();
    await render(contaA, 'token-a');
    await act(async () => { botao('Consultar vínculos')!.props.onPress(); await flush(); });
    expect(opcoes().map((node) => node.props.accessibilityLabel)).toEqual(['Avaliação de 10/03/2026 · revisão 1', 'Foto 1 da avaliação de 10/03/2026']);
    await act(async () => { botao('Foto compartilhada em 02/12/2026')!.props.onPress(); await flush(); });
    expect(contaA).toHaveBeenCalledWith(`${baseUrl}/vinculos-acompanhamento/personal/destino-personal/compartilhamentos/itens/fotos/foto-9`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token-a', 'Cache-Control': 'no-store' } }));
    expect(renderer!.root.findAllByType('Image')).toHaveLength(1);
    expect(midia.criados).toHaveLength(1);

    conta.email = 'outra@example.test';
    const contaB = vi.fn<typeof fetch>(async () => json([]));
    await render(contaB, 'token-b');
    expect(midia.apagados).toEqual(midia.criados);
    expect(renderer!.root.findAllByType('Image')).toHaveLength(0);
    expect(opcoes()).toHaveLength(0);
    expect(botao('Foto compartilhada em 02/12/2026')).toBeUndefined();
    expect(contaB).not.toHaveBeenCalled();
  });
});
