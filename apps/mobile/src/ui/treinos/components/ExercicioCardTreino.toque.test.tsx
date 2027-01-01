import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ExercicioCardTreino } from './ExercicioCardTreino';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR', useT: () => (chave: string, valores?: { nome: string }) => (valores?.nome ? `${chave}|${valores.nome}` : chave),
}));

interface Alvo { width: number; height: number; marginLeft?: number }
const estilo = (no: ReactTestInstance) => {
  const bruto = no.props.style as unknown;
  const resolvido = typeof bruto === 'function' ? (bruto as (s: { pressed: boolean }) => unknown)({ pressed: false }) : bruto;
  return Object.assign({}, ...[resolvido].flat(Infinity).filter(Boolean)) as Alvo & { gap: number };
};

async function montar(inGroup: boolean) {
  let r!: ReactTestRenderer;
  const props = {
    item: {
      treinoExercicioId: 'te1', exercicioId: 'e1', name: 'Supino', groupMuscle: 'Peito', category: null, ordem: 1, metodo: 'normal',
      grupoId: null, isFirst: false, isLast: false, mediaLocal: null, mediaOnline: null,
    },
    inGroup, alternativas: [], canVincular: false, onSairDoGrupo: null,
  } as unknown as Parameters<typeof ExercicioCardTreino>[0];
  await act(async () => { r = TestRenderer.create(createElement(ExercicioCardTreino, props)); });
  return (rotulo: string) => r.root.find((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityLabel === `treinos.card.${rotulo}|Supino`);
}
const alvo = (no: ReactTestInstance) => {
  const { width, height } = estilo(no);
  const folga = no.props.hitSlop as Record<'top' | 'bottom' | 'left' | 'right', number>;
  return { ...folga, largura: width + folga.left + folga.right, altura: height + folga.top + folga.bottom };
};

describe('ExercicioCardTreino: alvos de toque', () => {
  it('setas e remover têm pelo menos 44 dp, dizem o que fazem e não disputam o mesmo toque', async () => {
    const botao = await montar(false);
    const [subir, descer, remover] = ['moverCima', 'moverBaixo', 'remover'].map((rotulo) => botao(rotulo));
    for (const no of [subir, descer, remover]) {
      expect(alvo(no).largura).toBeGreaterThanOrEqual(44);
      expect(alvo(no).altura).toBeGreaterThanOrEqual(44);
    }
    const { gap } = estilo(subir.parent!.parent!);
    expect(alvo(subir).right + alvo(descer).left).toBeLessThanOrEqual(gap);
    expect(alvo(descer).right + alvo(remover).left).toBeLessThanOrEqual(gap + estilo(remover).marginLeft!);
  });

  it('dentro do bi-set, as setas empilhadas também', async () => {
    const botao = await montar(true);
    const [subir, descer] = ['moverCima', 'moverBaixo'].map((rotulo) => botao(rotulo));
    for (const no of [subir, descer]) {
      expect(alvo(no).largura).toBeGreaterThanOrEqual(44);
      expect(alvo(no).altura).toBeGreaterThanOrEqual(44);
    }
    expect(alvo(subir).bottom + alvo(descer).top).toBeLessThanOrEqual(estilo(subir.parent!.parent!).gap);
  });
});
