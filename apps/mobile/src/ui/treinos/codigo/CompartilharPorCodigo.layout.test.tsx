import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { CompartilharPorCodigo } from './CompartilharPorCodigo';
import type { CodigosTreinoDaTela } from './tipos';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Share: {}, StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), View: host('View'),
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const estilo = (no: ReactTestInstance) => Object.assign({}, ...[no.props.style].flat(Infinity).filter(Boolean)) as Record<string, unknown>;

it('os botões de um código quebram de linha em vez de sair do cartão, com alvo de toque inteiro', async () => {
  const item = { codigo: 'ABCDEF23', nome: 'Peito', criadoEm: '2026-12-31T12:00:00Z', expiraEm: '2027-01-30T12:00:00Z' };
  const codigos = {
    codigos: { listar: async () => [item] }, contaAtual: () => 'conta', aoMudarConta: () => () => undefined,
  } as unknown as CodigosTreinoDaTela;
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<CompartilharPorCodigo treinoId="t1" codigos={codigos} />); });
  const botao = (rotulo: string) => r.root.find((n) => (n.type as unknown) === 'Pressable'
    && n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === rotulo).length > 0);
  await act(async () => { botao('treinos.codigo.compartilhar').props.onPress(); });

  const cancelar = botao('treinos.codigo.cancelar');
  const linha = r.root.findAll((n) => (n.type as unknown) === 'View' && n.findAll((f) => f === cancelar).length > 0).pop()!;
  expect(estilo(linha)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  expect(estilo(cancelar).minHeight).toBeGreaterThanOrEqual(44);
});
