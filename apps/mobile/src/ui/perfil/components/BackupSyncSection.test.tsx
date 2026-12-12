import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { BackupSyncSection, type ContaPerfilDependencies } from './BackupSyncSection';

/** Smoke test de render: este componente nunca era executado por teste. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  TextInput: host('TextInput'),
  ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));

const useBackupSync = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useBackupSync', () => ({ useBackupSync }));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return {
    ThemeContext: react.createContext(colors),
    useTheme: () => colors,
  };
});

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
  useLocale: () => 'pt-BR',
}));

const emailVerification = {
  status: vi.fn(async () => ({ email: 'a@b.com', state: 'unverified', retryAt: null })),
};

async function render(cadastroProfissional?: ContaPerfilDependencies['cadastroProfissional']): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(BackupSyncSection, { backup: { emailVerification, cadastroProfissional } as never }));
  });
  return renderer;
}

describe('BackupSyncSection', () => {
  it('deslogado: mostra o formulário e alterna para o modo de criar conta', async () => {
    const register = vi.fn();
    useBackupSync.mockReturnValue({
      authenticated: false,
      email: null,
      busy: false,
      status: null,
      login: vi.fn(),
      register,
      logout: vi.fn(),
      syncNow: vi.fn(),
    });

    const renderer = await render();

    let texts = renderer.root.findAllByType('Text').map((n) => n.props.children);
    expect(texts).toContain('perfil.backup.semConta');

    const toggle = renderer.root
      .findAllByType('Pressable')
      .find((p) => p.findAllByType('Text').some((t) => t.props.children === 'perfil.backup.semConta'));
    await act(async () => {
      (toggle!.props as { onPress: () => void }).onPress();
    });

    texts = renderer.root.findAllByType('Text').map((n) => n.props.children);
    expect(texts).toContain('perfil.backup.jaTemConta');
    expect(texts).toContain('perfil.backup.criarConta');
    expect(texts).not.toContain('perfil.backup.semConta');

    const inputs = renderer.root.findAllByType('TextInput');
    await act(async () => { (inputs[0].props as { onChangeText: (v: string) => void }).onChangeText('Fulano'); });
    await act(async () => { (inputs[1].props as { onChangeText: (v: string) => void }).onChangeText('a@b.com'); });
    await act(async () => { (inputs[2].props as { onChangeText: (v: string) => void }).onChangeText('senha123'); });

    const submit = renderer.root
      .findAllByType('Pressable')
      .find((p) => p.findAllByType('Text').some((t) => t.props.children === 'perfil.backup.criarConta'));
    await act(async () => {
      (submit!.props as { onPress: () => void }).onPress();
    });
    expect(register).toHaveBeenCalledWith('a@b.com', 'senha123', 'Fulano');
  });

  it('autenticado: mostra o email conectado e chama syncNow', async () => {
    const syncNow = vi.fn();
    useBackupSync.mockReturnValue({
      authenticated: true,
      email: 'a@b.com',
      busy: false,
      status: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      syncNow,
    });

    const renderer = await render();

    const texts = renderer.root.findAllByType('Text').map((n) => n.props.children);
    expect(texts).toContain('a@b.com');
    expect(texts).toContain('E-mail não confirmado');

    const sync = renderer.root
      .findAllByType('Pressable')
      .find((p) => p.findAllByType('Text').some((t) => t.props.children === 'perfil.backup.sincronizarAgora'));
    await act(async () => {
      (sync!.props as { onPress: () => void }).onPress();
    });
    expect(syncNow).toHaveBeenCalled();
  });

  it('permite abrir o cadastro profissional com o e-mail ainda não confirmado', async () => {
    useBackupSync.mockReturnValue({ authenticated: true, email: 'a@b.com', busy: false });
    const consultar = vi.fn().mockResolvedValue(null);
    const renderer = await render({
      consultar,
      solicitar: vi.fn(),
      reapresentar: vi.fn(),
      abrirCip: vi.fn(),
      encerrar: vi.fn(),
    });
    const abrir = renderer.root.findAllByType('Pressable')
      .find((p) => p.findAllByType('Text').some((t) => t.props.children === 'cadastroProfissional.abrir'));

    await act(async () => { (abrir!.props as { onPress: () => void }).onPress(); });

    expect(consultar).toHaveBeenCalledWith('a@b.com');
    const texts = renderer.root.findAllByType('Text').map((n) => n.props.children);
    expect(texts).toContain('cadastroProfissional.instrucoes');
    expect(texts).toContain('E-mail não confirmado');
  });
});
