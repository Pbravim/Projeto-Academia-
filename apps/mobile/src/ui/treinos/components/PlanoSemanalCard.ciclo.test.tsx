import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PlanoSemanalCard } from './PlanoSemanalCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

const plano = { seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };

async function render(over: Partial<Parameters<typeof PlanoSemanalCard>[0]> = {}) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(PlanoSemanalCard, { plano, treinos: [], isLoading: false, onSelectDia: vi.fn(), ...over }));
  });
  return renderer;
}
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);
const editar = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.testID === 'editar-plano');

describe('PlanoSemanalCard — ciclo', () => {
  it('sem ciclo injetado o cartão fica como sempre foi', async () => {
    const r = await render();
    expect(editar(r)).toHaveLength(0);
    expect(textos(r)).not.toContain('plano.ciclo.periodizar');
  });

  it('quem não periodiza vê o convite "Periodizar"', async () => {
    const onEditarPlano = vi.fn();
    const r = await render({ onEditarPlano, resumoCiclo: null });
    expect(textos(r)).toContain('plano.ciclo.periodizar');
    await act(async () => { (editar(r)[0].props as { onPress: () => void }).onPress(); });
    expect(onEditarPlano).toHaveBeenCalledTimes(1);
  });

  it('com ciclo mostra a semana do bloco e o link de editar', async () => {
    const r = await render({ onEditarPlano: vi.fn(), resumoCiclo: 'Semana 2 de 4 · Acumulação' });
    expect(textos(r)).toContain('Semana 2 de 4 · Acumulação');
    expect(textos(r)).toContain('plano.ciclo.editar');
  });
});
