import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { LineChart } from './LineChart';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), View: host('View'),
  useWindowDimensions: () => ({ width: 384, height: 800 }),
}));
vi.mock('react-native-svg', () => ({
  default: host('Svg'), Circle: host('Circle'), Defs: host('Defs'), LinearGradient: host('LinearGradient'), Path: host('Path'), Stop: host('Stop'),
}));
vi.mock('./theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

const LARGURA = 384 - 80;
const estilo = (no: ReactTestInstance) => Object.assign({}, ...[no.props.style].flat(Infinity).filter(Boolean)) as Record<string, number>;

async function montar(valores: number[], formatValue = (v: number) => `${v} kg`) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<LineChart points={valores.map((value, i) => ({ value, label: `d${i}` }))} formatValue={formatValue} markMax />);
  });
  const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
  const acima = (texto: string) => nos('View').filter((v) => v.findAll((n) => (n.type as unknown) === 'Text' && n.props.children === texto).length).pop()!;
  return { nos, acima };
}

describe('LineChart', () => {
  it('o rótulo do eixo fica numa faixa à direita do desenho, sem cobrir o último ponto', async () => {
    const { nos, acima } = await montar([20, 20], (v) => `${v}.000 kg`);
    const svg = nos('Svg')[0];
    const rotulo = estilo(acima('20.000 kg'));
    expect((svg.props.width as number) + rotulo.width).toBeLessThanOrEqual(LARGURA);
    // O desenho tem folga dos dois lados: o primeiro e o último ponto aparecem inteiros.
    const [minX, , larguraVisivel] = (svg.props.viewBox as string).split(' ').map(Number);
    const pontos = nos('Circle').map((n) => ({ x: n.props.cx as number, r: n.props.r as number }));
    expect(pontos[0].x - pontos[0].r).toBeGreaterThanOrEqual(minX);
    expect(pontos[1].x + pontos[1].r).toBeLessThanOrEqual(minX + larguraVisivel);
  });

  it('repetir a maior carga não é recorde novo: o selo fica na primeira vez', async () => {
    const empate = await montar([20, 15, 20]);
    expect(estilo(empate.acima('PR')).left).toBe(0);
    const superou = await montar([15, 20, 22]);
    expect(estilo(superou.acima('PR')).left).toBeGreaterThan(LARGURA / 2);
  });

  it('o toque escolhe o ponto mais próximo, contando a folga da esquerda', async () => {
    const { nos } = await montar([10, 20, 30]);
    await act(async () => { nos('Pressable')[0].props.onPress({ nativeEvent: { locationX: 2 } }); });
    expect(nos('Text').map((n) => [n.props.children].flat().join(''))).toContain('10 kg · d0');
  });
});
