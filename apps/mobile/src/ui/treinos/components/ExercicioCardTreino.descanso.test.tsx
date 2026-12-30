import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ExercicioCardTreino } from './ExercicioCardTreino';

/** Atalhos de descanso em minutos no editor do treino. */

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
  return {
    ThemeContext: react.createContext(colors),
    useTheme: () => colors,
  };
});

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
}));

async function render(props: Parameters<typeof ExercicioCardTreino>[0]): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(ExercicioCardTreino, props));
  });
  return renderer;
}

/** O cartão abre recolhido: técnica, campos e substitutos só existem depois de tocar no resumo. */
async function abrir(renderer: ReactTestRenderer): Promise<void> {
  const resumo = renderer.root.find((n) => n.type === 'Pressable' && n.props.testID === 'resumo-te-1');
  await act(async () => { (resumo.props as { onPress: () => void }).onPress(); });
}

const baseProps: Parameters<typeof ExercicioCardTreino>[0] = {
  item: {
    treinoExercicioId: 'te-1',
    exercicioId: 'ex-1',
    name: 'Supino',
    groupMuscle: 'Peito',
    category: 'composto',
    ordem: 1,
    isFirst: true,
    isLast: true,
    metodo: 'normal',
    grupoId: null,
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
};

describe('ExercicioCardTreino — atalhos de descanso', () => {
  const atalho = (renderer: ReactTestRenderer, segundos: number) =>
    renderer.root.find((n) => n.type === 'Pressable' && n.props.testID === `descanso-${segundos}-te-1`);

  it('recolhido não mostra atalhos; aberto mostra os tempos por extenso', async () => {
    const renderer = await render(baseProps);
    expect(renderer.root.findAll((n) => n.type === 'Pressable' && String(n.props.testID).startsWith('descanso-'))).toHaveLength(0);

    await abrir(renderer);
    const rotulos = [30, 45, 60, 90, 120, 180].map((s) => atalho(renderer, s).findByType('Text').props.children);
    expect(rotulos).toEqual(['30 s', '45 s', '1 min', '1 min 30 s', '2 min', '3 min']);
  });

  it('marca o atalho que corresponde ao descanso atual', async () => {
    const renderer = await render(baseProps);
    await abrir(renderer);
    expect(atalho(renderer, 90).props.accessibilityState).toEqual({ selected: true });
    expect(atalho(renderer, 180).props.accessibilityState).toEqual({ selected: false });
  });

  it('tocar num atalho grava os segundos mantendo séries, reps e carga', async () => {
    const onChangeRecs = vi.fn();
    const renderer = await render({ ...baseProps, onChangeRecs });
    await abrir(renderer);

    await act(async () => { (atalho(renderer, 180).props as { onPress: () => void }).onPress(); });

    expect(onChangeRecs).toHaveBeenCalledWith('3', '8', '80', '180');
    expect(atalho(renderer, 180).props.accessibilityState).toEqual({ selected: true });
    expect(atalho(renderer, 90).props.accessibilityState).toEqual({ selected: false });
  });

  it('dentro de um grupo o descanso é do grupo: sem atalhos no cartão', async () => {
    const renderer = await render({ ...baseProps, item: { ...baseProps.item, grupoId: 'g-1' }, inGroup: true });
    await abrir(renderer);
    expect(renderer.root.findAll((n) => n.type === 'Pressable' && String(n.props.testID).startsWith('descanso-'))).toHaveLength(0);
  });
});
