import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { AlvoDaFicha } from './AlvoDaFicha';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({ View: host('View'), Text: host('Text'), StyleSheet: { create: (s: unknown) => s } }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key),
}));

async function render(props: { repeticoes: number | null; repeticoesMax: number | null; rirAlvo: number | null }) {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(createElement(AlvoDaFicha, props)); });
  return renderer;
}
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);

describe('AlvoDaFicha', () => {
  it('sem faixa nem esforço, não aparece', async () => {
    expect((await render({ repeticoes: 8, repeticoesMax: null, rirAlvo: null })).toJSON()).toBeNull();
    expect((await render({ repeticoes: 8, repeticoesMax: 8, rirAlvo: null })).toJSON()).toBeNull();
    expect((await render({ repeticoes: null, repeticoesMax: 12, rirAlvo: null })).toJSON()).toBeNull();
  });

  it('mostra a faixa e o esforço alvo', async () => {
    const r = await render({ repeticoes: 8, repeticoesMax: 12, rirAlvo: 2 });
    expect(textos(r)).toEqual(['plano.sessao.alvo', 'plano.sessao.alvoReps:8–12 · plano.sessao.alvoRir:2']);
  });

  it('esforço zero vira "ir até o limite"; só esforço mostra o valor único de repetições', async () => {
    expect(textos(await render({ repeticoes: 8, repeticoesMax: null, rirAlvo: 0 }))[1]).toBe('plano.sessao.alvoReps:8 · plano.sessao.alvoRirZero');
    expect(textos(await render({ repeticoes: null, repeticoesMax: null, rirAlvo: 3 }))[1]).toBe('plano.sessao.alvoRir:3');
  });
});
