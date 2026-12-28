import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PesoResumoCard } from './PesoResumoCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

async function render(props: Parameters<typeof PesoResumoCard>[0]): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(createElement(PesoResumoCard, props)); });
  return renderer;
}
const textos = (renderer: ReactTestRenderer) => renderer.root.findAllByType('Text').map((n) => n.props.children);
const cartao = (renderer: ReactTestRenderer) => renderer.root.findByType('Pressable');

describe('PesoResumoCard', () => {
  it('mostra peso atual, média de 7 dias e variação, e abre o peso ao tocar', async () => {
    const onPress = vi.fn();
    const renderer = await render({
      resumo: { pesoAtual: '79 kg', mediaMovel: '80,0 kg', variacao: { kg: '-2,0 kg', percentual: '-2,5%', aumentou: false } },
      onPress,
    });
    expect(textos(renderer)).toEqual(expect.arrayContaining(['79 kg', '80,0 kg', '-2,0 kg', 'peso.periodo.d30 · -2,5%']));
    expect(cartao(renderer).props.accessibilityLabel).toBe('peso.resumo.abrir');
    await act(async () => { cartao(renderer).props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('sem média móvel nem variação mostra "sem dados", nunca zero', async () => {
    const renderer = await render({ resumo: { pesoAtual: '80 kg', mediaMovel: null, variacao: null }, onPress: vi.fn() });
    expect(textos(renderer).filter((t) => t === 'peso.semMedia')).toHaveLength(2);
    expect(textos(renderer)).toContain('peso.periodo.d30');
  });

  it('sem registro convida a registrar', async () => {
    const renderer = await render({ resumo: { pesoAtual: null, mediaMovel: null, variacao: null }, onPress: vi.fn() });
    expect(textos(renderer)).toContain('peso.resumo.vazio');
    expect(textos(renderer)).not.toContain('peso.mediaMovel');
    expect(cartao(renderer).props.accessibilityLabel).toBe('peso.resumo.registrar');
  });

  it('sem ação de abrir, o cartão fica só informativo', async () => {
    const renderer = await render({ resumo: { pesoAtual: '80 kg', mediaMovel: null, variacao: null } });
    expect(cartao(renderer).props.disabled).toBe(true);
    expect(textos(renderer)).not.toContain('›');
  });
});
