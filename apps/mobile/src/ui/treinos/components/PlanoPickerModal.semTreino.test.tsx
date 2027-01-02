import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { PlanoPickerModal } from './PlanoPickerModal';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  Animated: { View: host('AnimatedView'), Value: class { setValue = vi.fn(); } },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/components/FaixaDaBarraDoSistema', () => ({ FaixaDaBarraDoSistema: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string) => chave.split('.').reduce<unknown>(
    (no, parte) => (no as Record<string, unknown>)[parte], idioma.atual === 'pt-BR' ? ptBR : enUS,
  ),
}));

describe('PlanoPickerModal — opção de deixar o dia sem treino', () => {
  it.each([['pt-BR', 'Sem treino', 'Descanso'], ['en-US', 'No workout', 'Rest']] as const)(
    'em %s a opção diz "%s" e grava o dia vazio', async (locale, esperado, antigo) => {
      idioma.atual = locale;
      const onSelect = vi.fn(async () => {});
      let r!: ReactTestRenderer;
      await act(async () => {
        r = TestRenderer.create(<PlanoPickerModal dia="ter" treinos={[]} treinosVazios={new Set()} treinoAtualId={null}
          onSelect={onSelect} onClose={vi.fn()} />);
      });
      const textos = (no = r.root) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);
      expect(textos()).not.toContain(antigo);
      const opcao = r.root.findAll((n) => (n.type as unknown) === 'Pressable').find((n) => textos(n).includes(esperado));
      expect(opcao).toBeDefined();
      await act(async () => { opcao!.props.onPress(); });
      expect(onSelect).toHaveBeenCalledWith(null);
    });
});
