import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { AvisoSemBackup } from './AvisoSemBackup';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/theme', () => ({
  useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
}));

describe('AvisoSemBackup', () => {
  it('diz que não há backup e leva à seção de backup ao tocar', async () => {
    const onAbrir = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(createElement(AvisoSemBackup, { onAbrir }));
    });

    const textos = renderer.root.findAllByType('Text' as never).map((n) => n.props.children);
    expect(textos).toEqual(['perfil.backup.avisoTitulo', 'perfil.backup.avisoTexto', 'perfil.backup.avisoAcao']);

    await act(async () => { renderer.root.findByType('Pressable' as never).props.onPress(); });
    expect(onAbrir).toHaveBeenCalledTimes(1);
  });
});
