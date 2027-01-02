import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { SessaoInicioScreen } from './SessaoInicioScreen';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), ScrollView: host('ScrollView'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/CicloSemanaCard', () => ({ CicloSemanaCard: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string) => chave.split('.').reduce<unknown>(
    (no, parte) => (no as Record<string, unknown>)[parte], idioma.atual === 'pt-BR' ? ptBR : enUS,
  ),
  useLocale: () => idioma.atual,
}));

describe('SessaoInicioScreen — hoje sem treino no plano', () => {
  it.each([
    ['pt-BR', 'Hoje não há treino no plano', /descans/i],
    ['en-US', 'No workout in today’s plan', /\brest\b/i],
  ] as const)('em %s o aviso não afirma descanso', async (locale, titulo, descanso) => {
    idioma.atual = locale;
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(<SessaoInicioScreen treinos={[]} treinosComExercicios={new Set()} sugestao={null} hojeEhDescanso
        errorMessage={null} isIniciando={false} onIniciar={vi.fn()} onIniciarLivre={vi.fn()} />);
    });
    const textos = r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => String(n.props.children));
    expect(textos).toContain(titulo);
    expect(textos.filter((texto) => descanso.test(texto))).toEqual([]);
  });
});
