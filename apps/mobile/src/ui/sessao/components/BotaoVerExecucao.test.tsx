import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { BotaoVerExecucao } from './BotaoVerExecucao';

/** #315: "Ver execução" com alvo de toque de 48 e papel de botão. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  Text: host('Text'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../exercises/midiaAtiva', () => ({ midiaAtiva: () => ({ uri: 'x' }) }));
vi.mock('../../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

describe('BotaoVerExecucao', () => {
  it('é um botão com pelo menos 48 de altura', async () => {
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(createElement(BotaoVerExecucao, { mediaOnline: 'x', mediaLocal: null, aberto: false, onPress: vi.fn() }));
    });
    const botao = r.root.find((n) => (n.type as unknown) === 'Pressable');
    expect(botao.props.accessibilityRole).toBe('button');
    expect(botao.props.style({ pressed: false })[0].minHeight).toBeGreaterThanOrEqual(48);
  });
});
