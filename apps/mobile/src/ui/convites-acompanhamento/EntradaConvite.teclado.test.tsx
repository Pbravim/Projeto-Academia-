import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { EntradaConvite } from './EntradaConvite';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Modal: host('Modal'), ScrollView: host('ScrollView'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  View: host('View'), Text: host('Text'), Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('./OpcaoRetorno', () => ({ OpcaoRetorno: () => null }));
vi.mock('./useConvitePendente', () => ({
  useConvitePendente: () => ({ convite: { id: 1, token: 't' }, fechar: vi.fn(), descartar: vi.fn(), guardarEspera: vi.fn() }),
}));
vi.mock('../perfil/hooks/useBackupSync', () => ({ useBackupSync: () => ({ ready: true, authenticated: false, email: null }) }));
vi.mock('../perfil/components/ContaAccessForm', () => ({ ContaAccessForm: host('ContaAccessForm') }));
vi.mock('../email-verification/EmailVerificationSection', () => ({ EmailVerificationSection: () => null }));
vi.mock('../shared/components/PrimaryButton', () => ({ PrimaryButton: () => null }));
vi.mock('../shared/components/SecondaryButton', () => ({ SecondaryButton: () => null }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

it('no Android, o formulário de entrar do convite abre espaço para o teclado', async () => {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(EntradaConvite, { backup: {} as never, api: {} as never })); });
  const area = r.root.find((n) => n.type === ('KeyboardAvoidingView' as never));
  expect(area.props.behavior).toBe('padding');
  expect(area.findAll((n) => n.type === ('ContaAccessForm' as never))).toHaveLength(1);
});
