import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { RestTimerBanner } from './RestTimerBanner';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Animated: { View: host('Animated.View') }, AppState: { addEventListener: () => ({ remove: () => {} }) }, Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), Vibration: { vibrate: () => {} }, View: host('View'),
}));
vi.mock('../hooks/useRestTimerCorner', () => ({ useRestTimerCorner: () => ({ panHandlers: {}, animatedStyle: {}, positionStyle: {} }) }));
vi.mock('../restTimerNotification', () => ({ startRestNotification: async () => {}, cancelRestNotification: async () => {} }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave }));

it('o descanso pequeno é um botão que diz o tempo e o que faz, com alvo de 48 dp', async () => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <RestTimerBanner nome="Supino" total={90} runId={1} minimized onToggleMinimized={vi.fn()} onSkip={vi.fn()} onDone={vi.fn()} />,
    );
  });
  const pilula = r.root.find((n) => (n.type as unknown) === 'Pressable');
  expect(pilula.props.accessibilityRole).toBe('button');
  expect(pilula.props.accessibilityLabel).toBe('sessao.common.descanso 1:30. sessao.timer.expandir');
  expect((pilula.props.style as { minHeight: number }).minHeight).toBeGreaterThanOrEqual(48);
  await act(async () => { r.unmount(); });
});
