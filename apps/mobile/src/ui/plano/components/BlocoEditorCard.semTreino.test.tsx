import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { semanaVazia } from '../presenters/rascunhoPlano';

import { BlocoEditorCard } from './BlocoEditorCard';

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

it('dia sem treino na semana do bloco mostra "–", lido como "Sem treino"', async () => {
  const props = {
    bloco: { chave: 'b1', id: 'b1', nome: 'Bloco 1', objetivo: 'livre', semanas: 4, regra: 'livre', semana: semanaVazia() },
    numero: 1, primeiro: true, ultimo: true, unico: true, atual: false, nomeDoTreino: () => undefined, onDia: vi.fn(),
    onNome: vi.fn(), onObjetivo: vi.fn(), onRegra: vi.fn(), onSemanas: vi.fn(), onMover: vi.fn(), onRemover: vi.fn(),
  } as unknown as Parameters<typeof BlocoEditorCard>[0];
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(BlocoEditorCard, props)); });

  const dias = r.root.findAll((n) => (n.type as unknown) === 'Pressable'
    && String(n.props.accessibilityLabel).startsWith('treinos.plano.dia.'));
  expect(dias).toHaveLength(7);
  for (const dia of dias) {
    const textos = dia.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);
    expect(textos).toContain('–');
    expect(textos).not.toContain('treinos.plano.descanso');
    expect(dia.props.accessibilityLabel).toMatch(/ · treinos\.plano\.semTreino$/);
  }
});
