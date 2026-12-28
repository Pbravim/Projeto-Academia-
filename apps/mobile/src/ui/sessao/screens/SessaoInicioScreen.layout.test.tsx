import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';

import { SessaoInicioScreen } from './SessaoInicioScreen';

/** #162: descrição longa não pode empurrar o botão "Começar" para fora do cartão. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  ScrollView: host('ScrollView'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
  useLocale: () => 'pt-BR',
}));

const OBJETIVO = 'Hipertrofia com foco em quadríceps. Faça a cadeira extensora de forma unilateral.';

const treino: TreinoPrimitives = {
  id: 't1',
  name: 'Treino A',
  objetivo: OBJETIVO,
  createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-01-01T10:00:00.000Z',
};

type Estilo = Record<string, unknown>;

function estiloDe(node: ReactTestInstance): Estilo {
  const bruto = node.props.style as unknown;
  const resolvido = typeof bruto === 'function' ? (bruto as (s: { pressed: boolean }) => unknown)({ pressed: false }) : bruto;
  return Object.assign({}, ...[resolvido].flat(Infinity).filter(Boolean)) as Estilo;
}

/** Linha do cartão: [bloco de texto, botão]. */
function colunasDoCartao(renderer: ReactTestRenderer, botaoIndex: number) {
  const botao = renderer.root
    .findAllByType('Pressable')
    .filter((p) => p.findAllByType('Text').some((t) => t.props.children === 'sessao.inicio.comecar'))[botaoIndex];
  const cartao = botao.parent!.parent!;
  const texto = cartao.findAllByType('View').find((v) => v.parent?.parent === cartao)!;
  return { texto, botao };
}

async function render(comSugestao: boolean): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      createElement(SessaoInicioScreen, {
        treinos: [treino],
        treinosComExercicios: new Set(['t1']),
        sugestao: comSugestao ? { treino, fonte: 'historico', ultimaSessao: null } as never : null,
        errorMessage: null,
        isIniciando: false,
        onIniciar: vi.fn(async () => {}),
        onIniciarLivre: vi.fn(async () => {}),
      }),
    );
  });
  return renderer;
}

describe('SessaoInicioScreen — layout dos cartões (#162)', () => {
  it.each([
    ['lista "Escolha o treino"', false],
    ['cartão "Sugerido para hoje"', true],
  ])('%s: o texto encolhe e o botão fica inteiro', async (_nome, comSugestao) => {
    const { texto, botao } = colunasDoCartao(await render(comSugestao), 0);

    expect(texto.findAllByType('Text').map((t) => t.props.children)).toContain(OBJETIVO);
    expect(estiloDe(texto)).toMatchObject({ flex: 1, minWidth: 0 });
    expect(estiloDe(botao)).toMatchObject({ flexShrink: 0 });
  });
});
