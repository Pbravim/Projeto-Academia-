import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';

import { PlanoSemanalCard } from './PlanoSemanalCard';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

const estilo = (no: ReactTestInstance) => {
  const bruto = no.props.style as unknown;
  const resolvido = typeof bruto === 'function' ? (bruto as (s: { pressed: boolean }) => unknown)({ pressed: false }) : bruto;
  return Object.assign({}, ...[resolvido].flat(Infinity).filter(Boolean)) as Record<string, number>;
};

it('a semana é legível: um dia por linha, alvo de toque e letra grandes, nome do treino inteiro', async () => {
  const nome = 'Superior A com ênfase em costas';
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<PlanoSemanalCard plano={{ [diaSemanaHoje()]: 't1' } as never} isLoading={false} onSelectDia={vi.fn()}
      treinos={[{ id: 't1', name: nome } as TreinoPrimitives]} />);
  });
  const dias = r.root.findAll((n) => (n.type as unknown) === 'Pressable');
  expect(dias).toHaveLength(7);
  for (const dia of dias) {
    // Altura mínima, nunca fixa: com a fonte do sistema grande a linha cresce.
    expect(estilo(dia).minHeight).toBeGreaterThanOrEqual(48);
    expect(estilo(dia).height).toBeUndefined();
    for (const texto of dia.findAll((n) => (n.type as unknown) === 'Text')) expect(estilo(texto).fontSize).toBeGreaterThanOrEqual(12);
  }
  const textos = r.root.findAll((n) => (n.type as unknown) === 'Text');
  const treino = textos.find((n) => n.props.children === nome)!;
  expect(estilo(treino).fontSize).toBeGreaterThanOrEqual(16);
  expect(treino.props.numberOfLines).toBe(2);
  // O dia de hoje não depende só da cor.
  expect(textos.filter((n) => n.props.children === 'treinos.plano.hoje')).toHaveLength(1);
});
