import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { TreinoDoDiaModal } from './TreinoDoDiaModal';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string) => chave.split('.').reduce<unknown>(
    (no, parte) => (no as Record<string, unknown>)[parte], idioma.atual === 'pt-BR' ? ptBR : enUS,
  ),
}));

describe('TreinoDoDiaModal — opção de deixar o dia sem treino', () => {
  it.each([['pt-BR', 'Sem treino'], ['en-US', 'No workout']] as const)('em %s a primeira opção diz "%s"', async (locale, esperado) => {
    idioma.atual = locale;
    const onEscolher = vi.fn();
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(<TreinoDoDiaModal dia="TER" treinos={[{ id: 't1', name: 'Treino A' }]} treinoAtualId={null}
        onEscolher={onEscolher} onFechar={vi.fn()} />);
    });
    const opcao = r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityState !== undefined)[0];
    expect(opcao.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children)).toEqual([esperado]);
    expect(opcao.props.accessibilityState).toEqual({ selected: true });
    await act(async () => { opcao.props.onPress(); });
    expect(onEscolher).toHaveBeenCalledWith(null);
  });
});
