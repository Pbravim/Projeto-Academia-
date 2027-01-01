import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { semanaVazia } from '../presenters/rascunhoPlano';

import { BlocoEditorCard } from './BlocoEditorCard';

/** #273 A7: a semana do bloco eram 7 colunas com siglas de 9 a 11 pontos, ilegíveis em tela estreita. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

const LONGO = 'Peito, ombro e tríceps com foco em força';
const onDia = vi.fn();
let r: ReactTestRenderer;
beforeEach(async () => {
  const props = {
    bloco: { chave: 'b1', id: 'b1', nome: 'Bloco 1', objetivo: 'livre', semanas: 4, regra: 'livre', semana: { ...semanaVazia(), seg: 't1' } },
    numero: 1, primeiro: false, ultimo: true, unico: false, atual: false, nomeDoTreino: (id: string) => (id === 't1' ? LONGO : undefined), onDia,
    onNome: vi.fn(), onObjetivo: vi.fn(), onRegra: vi.fn(), onSemanas: vi.fn(), onMover: vi.fn(), onRemover: vi.fn(),
  } as unknown as Parameters<typeof BlocoEditorCard>[0];
  await act(async () => { r = TestRenderer.create(createElement(BlocoEditorCard, props)); });
});

const estilo = (n: ReactTestInstance): Record<string, number> => {
  const s = typeof n.props.style === 'function' ? n.props.style({ pressed: false }) : n.props.style;
  return Object.assign({}, ...[s].flat().filter(Boolean));
};
const botoes = () => r.root.findAll((n) => (n.type as unknown) === 'Pressable');
const dias = () => botoes().filter((n) => String(n.props.accessibilityLabel).startsWith('treinos.plano.dia.'));
const textosDe = (n: ReactTestInstance) => n.findAll((x) => (x.type as unknown) === 'Text');

describe('BlocoEditorCard — semana do bloco', () => {
  it('um dia por linha, com o nome inteiro do treino e "Descanso" por extenso', () => {
    expect(dias()).toHaveLength(7);
    expect(textosDe(dias()[0]).map((t) => t.props.children)).toContain(LONGO);
    expect(textosDe(dias()[1]).map((t) => t.props.children)).toContain('treinos.plano.descanso');
    expect(estilo(dias()[0]).flexDirection).toBe('row');
    expect(estilo(dias()[0].parent!.parent!).flexDirection).toBeUndefined();
  });

  it('nenhum texto do cartão fica abaixo de 11, e os dos dias são de pelo menos 13', () => {
    expect(Math.min(...textosDe(r.root).map((t) => estilo(t).fontSize))).toBeGreaterThanOrEqual(11);
    for (const dia of dias()) for (const t of textosDe(dia)) expect(estilo(t).fontSize).toBeGreaterThanOrEqual(13);
  });

  it('todo botão tem pelo menos 48 de altura', () => {
    for (const b of botoes()) expect(Math.max(estilo(b).height ?? 0, estilo(b).minHeight ?? 0)).toBeGreaterThanOrEqual(48);
  });

  it('tocar na linha escolhe o treino do dia', async () => {
    await act(async () => { dias()[2].props.onPress(); });
    expect(onDia).toHaveBeenCalledWith('qua');
  });
});
