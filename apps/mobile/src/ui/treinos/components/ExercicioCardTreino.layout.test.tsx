import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ExercicioCardTreino } from './ExercicioCardTreino';

/** #166: "✕" separado das setas e nome do exercício sem truncar. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  TextInput: host('TextInput'),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('expo-image', () => ({ Image: host('Image') }));

vi.mock('../../shared/exerciseMedia', () => ({
  resolveThumbSource: vi.fn(() => null),
  resolveThumbSourceOrPlaceholder: vi.fn(() => ({ uri: 'placeholder' })),
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
}));

const NOME = 'Banco Pegada Supinada com Halteres no Banco Inclinado';

type Estilo = Record<string, unknown>;

function estiloDe(node: ReactTestInstance): Estilo {
  const bruto = node.props.style as unknown;
  const resolvido = typeof bruto === 'function' ? (bruto as (s: { pressed: boolean }) => unknown)({ pressed: false }) : bruto;
  return Object.assign({}, ...[resolvido].flat(Infinity).filter(Boolean)) as Estilo;
}

async function render(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      createElement(ExercicioCardTreino, {
        item: {
          treinoExercicioId: 'te-1', exercicioId: 'ex-1', name: NOME, groupMuscle: 'Peito',
          category: 'composto', ordem: 2, isFirst: false, isLast: false, metodo: 'normal', grupoId: null,
        },
        seriesRecomendadas: 3,
        execucoesRecomendadas: 8,
        cargaPadrao: 80,
        tempoDescansoSegundos: 90,
        alternativas: [],
        canVincular: false,
        onMoveUp: vi.fn(),
        onMoveDown: vi.fn(),
        onDesvincular: vi.fn(),
        onChangeRecs: vi.fn(),
        onUpdateMetodo: vi.fn(async () => {}),
        onVincular: vi.fn(async () => {}),
        onSairDoGrupo: null,
        onOpenSubstitutoPicker: vi.fn(),
        onRemoveAlternativa: vi.fn(),
        onViewMedia: vi.fn(),
      }),
    );
  });
  return renderer;
}

function botao(renderer: ReactTestRenderer, simbolo: string): ReactTestInstance {
  return renderer.root
    .findAllByType('Pressable')
    .find((p) => p.findAllByType('Text').some((t) => t.props.children === simbolo))!;
}

describe('ExercicioCardTreino — layout do cabeçalho (#166)', () => {
  it('o nome quebra em quantas linhas precisar, sem reticências', async () => {
    const renderer = await render();
    const nome = renderer.root.findAllByType('Text').find((t) => t.props.children === NOME)!;

    expect(nome.props.numberOfLines).toBeUndefined();
    expect(estiloDe(nome.parent!.parent!)).toMatchObject({ flex: 1, minWidth: 0 });
  });

  it('o remover fica afastado das setas', async () => {
    const renderer = await render();

    expect(estiloDe(botao(renderer, '✕')).marginLeft).toBeGreaterThanOrEqual(12);
  });

  it('os botões não encolhem quando o nome é longo', async () => {
    const renderer = await render();
    const acoes = botao(renderer, '✕').parent!.parent!;

    expect(estiloDe(acoes)).toMatchObject({ flexShrink: 0 });
  });
});
