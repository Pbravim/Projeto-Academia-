import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { TreinoDoDiaModal } from './TreinoDoDiaModal';

/** #309: dia do bloco que aponta para um treino arquivado. */

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string) => chave.split('.').reduce<unknown>((no, parte) => (no as Record<string, unknown>)[parte], ptBR),
}));

const treinos = [{ id: 't1', name: 'Treino A', arquivado: false }, { id: 'v', name: 'Treino Velho', arquivado: true }];

async function abrir(treinoAtualId: string | null) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<TreinoDoDiaModal dia="TER" treinos={treinos} treinoAtualId={treinoAtualId}
      onEscolher={vi.fn()} onFechar={vi.fn()} />);
  });
  return r;
}

const textos = (no: ReactTestInstance) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as string);
const selecionados = (r: ReactTestRenderer) => r.root
  .findAll((n) => typeof n.type === 'string' && n.props.accessibilityState?.selected === true);

describe('TreinoDoDiaModal — dia com treino arquivado', () => {
  it('mostra o arquivado como selecionado, numa linha que não grava', async () => {
    const r = await abrir('v');
    const [linha, ...resto] = selecionados(r);
    expect(resto).toEqual([]);
    expect(linha.type).toBe('View');
    expect(linha.props.accessibilityLabel).toBe('Treino Velho, Treino arquivado.');
    expect(textos(linha)).toEqual(['Treino Velho', 'Treino arquivado.']);
  });

  it('não oferece o arquivado como opção em outro dia', async () => {
    const r = await abrir('t1');
    expect(textos(r.root)).not.toContain('Treino Velho');
  });

  it('opções e "Cancelar" têm pelo menos 48 de altura', async () => {
    const r = await abrir(null);
    const botoes = r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityRole === 'button');
    for (const botao of botoes) {
      const estilo = typeof botao.props.style === 'function' ? botao.props.style({ pressed: false }) : botao.props.style;
      expect([estilo].flat().find((s) => s?.minHeight)?.minHeight).toBeGreaterThanOrEqual(48);
    }
  });
});
