import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { DiasConectados } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { PlanoSemanalCard } from './PlanoSemanalCard';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

/** Rótulo acessível e textos visíveis da linha do dia. */
async function linhas(diasConectados?: DiasConectados) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<PlanoSemanalCard plano={{ seg: 't1', ter: null } as never} diasConectados={diasConectados}
      isLoading={false} onSelectDia={vi.fn()} treinos={[{ id: 't1', name: 'Treino A' } as TreinoPrimitives]} />);
  });
  return r.root.findAll((n) => (n.type as unknown) === 'Pressable').map((linha) => ({
    rotulo: linha.props.accessibilityLabel as string,
    textos: linha.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as string),
  }));
}

describe('PlanoSemanalCard — dia sem treino', () => {
  it('mostra "–" e o leitor de tela ouve "Sem treino"', async () => {
    const [seg, ter] = await linhas();
    expect(seg.textos).toContain('Treino A');
    expect(ter.textos).toContain('–');
    expect(ter.textos).not.toContain('treinos.plano.descanso');
    expect(ter.rotulo).toBe('treinos.plano.dia.ter · treinos.plano.semTreino');
  });

  it('descanso prescrito (dia conectado sem ficha) continua "Descanso"', async () => {
    const [, ter] = await linhas({ ter: { dia: 'ter', prescricaoId: null, nome: null } });
    expect(ter.textos).toContain('treinos.plano.descanso');
    expect(ter.textos).not.toContain('–');
    expect(ter.rotulo).toBe('treinos.plano.dia.ter · treinos.plano.descanso');
  });

  it('o rótulo acessível existe nos dois idiomas', () => {
    expect(ptBR.treinos.plano.semTreino).toBe('Sem treino');
    expect(enUS.treinos.plano.semTreino).toBe('No workout');
  });
});
