import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { AddExercicioSection } from './AddExercicioSection';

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
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null,
  resolveThumbSource: () => null,
  resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../../shared/theme', () => {
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

async function textos(props: { carregando?: boolean }): Promise<string[]> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      createElement(AddExercicioSection, { availableExercises: [], onAdd: async () => undefined, ...props }),
    );
  });
  return renderer.root.findAllByType('Text' as never).map((n) => String(n.props.children));
}

describe('AddExercicioSection — catálogo ainda carregando', () => {
  it('mostra "carregando" em vez de dizer que todos os exercícios já estão na sessão', async () => {
    const vistos = await textos({ carregando: true });
    expect(vistos).toContain('sessao.addExercicio.carregando');
    expect(vistos).not.toContain('sessao.addExercicio.empty');
  });

  it('com o catálogo carregado e nada disponível, mantém a mensagem de lista vazia', async () => {
    expect(await textos({ carregando: false })).toContain('sessao.addExercicio.empty');
    expect(await textos({})).toContain('sessao.addExercicio.empty');
  });
});
