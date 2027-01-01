import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BackupSyncService } from '../../../application/sync/BackupSyncService';
import { SyncEngine } from '../../../infrastructure/sync/SyncEngine';

import { BackupSyncSection, type ContaPerfilDependencies } from './BackupSyncSection';

/** O que a tela diz depois de "Sincronizar agora". O motor, o serviço e o hook são os de verdade; só o servidor é trocado. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s }, AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../../email-verification/EmailVerificationSection', () => ({ EmailVerificationSection: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const SEM_CONEXAO = 'Sem conexão. Seus dados estão guardados neste aparelho, e o envio é tentado de novo quando você voltar ao app.';
const semRede = () => Promise.reject(new Error('fetch failed: Unable to resolve host "api.exemplo"'));
const servidor = vi.fn();
let r: ReactTestRenderer;
const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as unknown);

async function sincronizar() {
  const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable')
    .find((p) => p.findAll((n) => (n.type as unknown) === 'Text' && n.props.children === 'Sincronizar agora').length > 0)!;
  await act(async () => { (botao.props.onPress as () => void)(); });
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
}

beforeEach(async () => {
  servidor.mockReset();
  const repo = () => ({ getDirty: async () => [], applyServerRows: async () => undefined });
  const storage = { getItem: async () => null, setItem: async () => undefined };
  const motor = new SyncEngine(
    { sync: servidor }, storage, repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), undefined, { attempts: 2, baseDelayMs: 0 },
  );
  const session = { isAuthenticated: () => true, email: 'a@exemplo' };
  const servico = new BackupSyncService(session as never, motor);
  const backup = { session, syncNow: () => servico.syncNow(), restore: async () => undefined } as unknown as ContaPerfilDependencies;
  await act(async () => { r = TestRenderer.create(createElement(BackupSyncSection, { backup })); });
});

describe('Sincronizar agora', () => {
  it('sem rede, diz que está sem conexão e nunca "Sincronizado"', async () => {
    servidor.mockImplementation(semRede);
    await sincronizar();
    expect(textos()).not.toContain('Sincronizado');
    expect(textos()).toContain(SEM_CONEXAO);
  });

  it('o "Sincronizado" de antes sai da tela quando a tentativa seguinte fica sem rede, e volta quando há rede', async () => {
    servidor.mockResolvedValue({ serverChanges: { exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [], seriesRegistradas: [], registrosPeso: [] }, newCursor: 'c' });
    await sincronizar();
    expect(textos()).toContain('Sincronizado');

    servidor.mockImplementationOnce(semRede).mockImplementationOnce(semRede);
    await sincronizar();
    expect(textos()).not.toContain('Sincronizado');
    expect(textos()).toContain(SEM_CONEXAO);

    await sincronizar();
    expect(textos()).toContain('Sincronizado');
    expect(textos()).not.toContain(SEM_CONEXAO);
  });
});
