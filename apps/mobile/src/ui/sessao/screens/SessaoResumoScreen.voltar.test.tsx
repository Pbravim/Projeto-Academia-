import { createElement, type ReactNode } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { SessaoResumoScreen } from './SessaoResumoScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../presenters/buildSessaoResumoViewModel', () => ({
  buildSessaoResumoViewModel: () => ({
    treinoNome: 'A', duracao: '1min', exerciciosRealizados: 0, totalExercicios: 0, totalSeriesValidas: 0, volumeTotal: '0', exercicios: [],
  }),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

it('o voltar do Android fecha o resumo da sessão em vez de sair do app', async () => {
  const pilha = criarPilhaDeVoltar();
  const onFechar = vi.fn();
  await act(async () => {
    TestRenderer.create(createElement(VoltarContext.Provider, { value: pilha },
      createElement(SessaoResumoScreen, { detalhe: {} as never, onFechar })));
  });

  expect(pilha.fecharTopo()).toBe(true);
  expect(onFechar).toHaveBeenCalledTimes(1);
});
