import type { PecaDivulgacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConviteAcompanhamentoApi } from '../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const announce = vi.hoisted(() => vi.fn());
const locale = vi.hoisted(() => ({ value: 'pt-BR' }));
const conta = vi.hoisted(() => ({ authenticated: true, email: 'aluna@example.test' }));
const platform = vi.hoisted(() => ({ OS: 'ios' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: platform, AccessibilityInfo: { announceForAccessibility: announce },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-network', () => ({ getNetworkStateAsync: vi.fn(), addNetworkStateListener: vi.fn() }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => locale.value }));
vi.mock('../perfil/hooks/useBackupSync', () => ({ useBackupSync: () => conta }));

const baseUrl = 'https://academia.example.test/api/v1';
const vinculo: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Beto Aluno', papel: 'personal', estado: 'encerrado',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: '2026-11-27T14:00:00Z', encerradoPor: 'aluno',
};
const pecaDaConta = (exercicio: string): PecaDivulgacao => ({
  id: `peca-${exercicio}`, criadaEm: '2026-11-26T00:00:00Z', revogadaEm: null,
  snapshot: { exercicio, inicio: '2026-11-01', fim: '2026-11-25', cargas: [{ data: '2026-11-03', cargaMaximaKg: 40 }] },
  canais: [{ nome: 'Instagram', estado: 'aceito', aceitoEm: '2026-11-26T00:00:00Z' }],
});

let renderer: ReactTestRenderer | undefined;

// Uma conta por token: o fetch responde conforme a conta autenticada naquele momento.
function servidor(contas: Record<string, { pecas: PecaDivulgacao[]; avisos: unknown[] }>) {
  return vi.fn<typeof fetch>(async (url, opcoes) => {
    const token = new Headers(opcoes?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
    const dados = contas[token];
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/vinculos-acompanhamento/personal')) return Response.json([vinculo]);
    if (path.endsWith('/vinculos-acompanhamento/aluno')) return Response.json([]);
    if (path.endsWith('/convites-acompanhamento/avisos')) return Response.json(dados.avisos);
    if (path.endsWith('/pecas-divulgacao/personal')) return Response.json(dados.pecas);
    if (path.includes('/compartilhamentos/')) return new Response(null, { status: 404 });
    throw new Error(`Rota inesperada: ${path}`);
  });
}

async function render(fetchFn: typeof fetch) {
  const getToken = async () => conta.email;
  const vinculos = new VinculoAcompanhamentoApi(baseUrl, getToken, fetchFn);
  const backup = {
    vinculos: { consultar: vinculos.consultar.bind(vinculos), encerrar: vinculos.encerrar.bind(vinculos) },
    prescricoes: new PrescricoesApi(baseUrl, getToken, fetchFn),
    convites: new ConviteAcompanhamentoApi(baseUrl, getToken, fetchFn),
    emailVerification: {
      status: vi.fn().mockResolvedValue({ email: conta.email, state: 'verified', retryAt: null }),
      request: vi.fn(), confirm: vi.fn(),
    },
    session: {} as never, syncNow: vi.fn(), restore: vi.fn(),
  };
  await act(async () => {
    const screen = <BackupSyncSection backup={backup} />;
    if (renderer) renderer.update(screen);
    else renderer = TestRenderer.create(screen);
  });
}

async function tocar(label: string) {
  const node = renderer!.root.findAllByType('Pressable').find((item) =>
    item.findAllByType('Text').some((text) => [text.props.children].flat().join('') === label));
  expect(node).toBeDefined();
  await act(async () => { await node!.props.onPress(); });
}

function texto() {
  return renderer!.root.findAllByType('Text').map((node) => [node.props.children].flat().join(''));
}

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  conta.email = 'aluna@example.test';
});

describe('peças de divulgação no Perfil do personal', () => {
  it('mostra o aviso genérico de revogação só para a conta destinatária', async () => {
    conta.email = 'personal-a@example.test';
    const fetchFn = servidor({
      'personal-a@example.test': { pecas: [], avisos: [
        { id: 'aviso-1', evento: 'peca-divulgacao-revogada', eventoId: 'peca-x', criadoEm: '2026-11-28T00:00:00Z' },
        { id: 'aviso-2', evento: 'vinculo-promovido', eventoId: 'vinculo-1', criadoEm: '2026-11-27T00:00:00Z' },
        { id: 'aviso-3', evento: 'evento-de-versao-futura', eventoId: 'x', criadoEm: '2026-11-26T00:00:00Z' },
      ] },
      'personal-b@example.test': { pecas: [], avisos: [] },
    });
    await render(fetchFn);
    await tocar('Consultar vínculos');
    expect(texto()).toEqual(expect.arrayContaining([
      'A autorização de uma peça de divulgação foi revogada. Ela não pode mais ser baixada pelo app.',
      'Uma vaga foi liberada e seu vínculo de acompanhamento foi ativado.',
    ]));
    expect(texto().join(' ')).not.toContain('peca-x');
    // Evento desconhecido pelo build não herda o texto de outro aviso.
    expect(texto().filter((linha) => linha.startsWith('Uma vaga foi liberada'))).toHaveLength(1);
    expect(texto().filter((linha) => linha.includes('peça de divulgação foi revogada'))).toHaveLength(1);

    conta.email = 'personal-b@example.test';
    await render(fetchFn);
    await tocar('Consultar vínculos');
    expect(texto().join(' ')).not.toContain('peça de divulgação foi revogada');
  });

  it('descarta as peças da conta anterior na troca de conta e consulta a nova conta ao reabrir', async () => {
    conta.email = 'personal-a@example.test';
    const fetchFn = servidor({
      'personal-a@example.test': { pecas: [pecaDaConta('Supino da conta A')], avisos: [] },
      'personal-b@example.test': { pecas: [pecaDaConta('Remada da conta B')], avisos: [] },
    });
    await render(fetchFn);
    await tocar('Consultar vínculos');
    await tocar('Abrir · Minhas peças de divulgação');
    expect(texto()).toContain('Supino da conta A');
    expect(texto()).toContain('Baixar · Instagram');

    conta.email = 'personal-b@example.test';
    await render(fetchFn);
    expect(texto()).not.toContain('Supino da conta A');
    expect(texto()).not.toContain('Baixar · Instagram');
    const chamadasAntes = fetchFn.mock.calls.length;
    await tocar('Consultar vínculos');
    await tocar('Abrir · Minhas peças de divulgação');
    expect(fetchFn.mock.calls.length).toBeGreaterThan(chamadasAntes);
    expect(texto()).toContain('Remada da conta B');
    expect(texto()).not.toContain('Supino da conta A');
  });
});
