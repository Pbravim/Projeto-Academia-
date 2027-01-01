import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { act as agir, renderHook } from '../../../test/renderHook';
import { type SessaoFeatureControllerDependencies, useSessaoFeatureController } from '../hooks/useSessaoFeatureController';

import { SessaoInicioScreen } from './SessaoInicioScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), ScrollView: host('ScrollView'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/CicloSemanaCard', () => ({ CicloSemanaCard: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR', translate: (_l: string, c: string) => c }));

const treino = { id: 't1', name: 'Peito', objetivo: null, createdAt: '', updatedAt: '' };

describe('início da sessão em dia de descanso', () => {
  it.each([true, false])('hojeEhDescanso = %s: diz que é descanso e a lista de treinos continua', async (hojeEhDescanso) => {
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(
        <SessaoInicioScreen treinos={[treino]} treinosComExercicios={new Set(['t1'])} sugestao={null} hojeEhDescanso={hojeEhDescanso}
          errorMessage={null} isIniciando={false} onIniciar={vi.fn()} onIniciarLivre={vi.fn()} />,
      );
    });
    const textos = r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);
    expect(textos.includes('sessao.inicio.descansoTitulo')).toBe(hojeEhDescanso);
    expect(textos).toContain('Peito');
    expect(textos).toContain('sessao.inicio.comecar');
  });

  it.each([[[treino], 'sessao.inicio.descansoDesc'], [[], 'sessao.inicio.descansoDescSemTreinos']])('só manda escolher um treino se houver algum (%#)', async (treinos, esperado) => {
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(
        <SessaoInicioScreen treinos={treinos} treinosComExercicios={new Set()} sugestao={null} hojeEhDescanso
          errorMessage={null} isIniciando={false} onIniciar={vi.fn()} onIniciarLivre={vi.fn()} />,
      );
    });
    const descricoes = r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => String(n.props.children))
      .filter((texto) => texto.startsWith('sessao.inicio.descansoDesc'));
    expect(descricoes).toEqual([esperado]);
  });

  it('o controlador lê se hoje é descanso junto com a sugestão', async () => {
    const deps = {
      getSessaoAtiva: { execute: async () => null }, sugerirTreino: { execute: async () => null }, hojeEhDescanso: async () => true,
      listTreinos: { execute: async () => [treino] }, listTreinoExercicios: { execute: async () => [] },
      onTreinosSincronizados: () => () => {}, logger: { error: vi.fn() },
    } as unknown as SessaoFeatureControllerDependencies;
    const { result } = await renderHook(() => useSessaoFeatureController(deps));
    await agir(async () => {});
    expect(result.current.hojeEhDescanso).toBe(true);
  });
});
