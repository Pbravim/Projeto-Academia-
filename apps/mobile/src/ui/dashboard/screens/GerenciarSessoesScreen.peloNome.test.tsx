import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { GerenciarSessoesScreen } from './GerenciarSessoesScreen';

/** A tela reúne sessões pelo nome do treino: "deste treino" prometia menos (ou mais) do que apaga. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: () => {} }) }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), View: host('View'),
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', async () => {
  const { translate } = await vi.importActual<typeof import('../../shared/i18n/core')>('../../shared/i18n/core');
  return { useLocale: () => 'pt-BR', useT: () => (chave: string, v?: Record<string, string | number>) => translate('pt-BR', chave, v) };
});

const sessao = (id: string) => ({ id, dataHoraInicio: '2026-12-01T10:00:00Z', dataHoraFim: null, duracaoMin: 40, volumeTotal: 500, melhorOrm: 80, arquivado: false });
let r: ReactTestRenderer;
async function abrir(treinoNome: string, quantas = 2, livres = false) {
  const props = {
    treinoNome, livres, sessoes: Array.from({ length: quantas }, (_, i) => sessao(`s${i}`)), sessoesArquivadas: [],
    onArquivar: vi.fn(), onDesarquivar: vi.fn(), onDeletar: vi.fn(), onArquivarTodas: vi.fn(), onDeletarTodas: vi.fn(), onBack: vi.fn(),
  } as unknown as Parameters<typeof GerenciarSessoesScreen>[0];
  await act(async () => { r = TestRenderer.create(createElement(GerenciarSessoesScreen, props)); });
}
const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
async function confirmacao(): Promise<string> {
  const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable')
    .find((p) => p.findAll((x) => String(x.props.children).startsWith('Excluir todo o histórico')).length > 0)!;
  await act(async () => { botao.props.onPress(); });
  return r.root.find((n) => (n.type as unknown) === 'ConfirmDialog').props.message;
}

describe('GerenciarSessoesScreen — excluir todo o histórico', () => {
  it('diz que apaga todas as sessões com aquele nome', async () => {
    await abrir('Upper A');
    expect(textos()).toContain('Apaga permanentemente todas as sessões com o nome "Upper A", incluindo as arquivadas.');
    expect(await confirmacao()).toContain('Todas as 2 sessões com o nome "Upper A"');
  });

  it('nas sessões livres não fala em nome', async () => {
    await abrir('Sessões livres', 2, true);
    expect(textos()).toContain('Apaga permanentemente todas as sessões livres, incluindo as arquivadas.');
    expect(await confirmacao()).toContain('Todas as 2 sessões livres');
  });

  it('com uma sessão, a pergunta fica no singular', async () => {
    await abrir('Upper A', 1);
    expect(await confirmacao()).toMatch(/^A única sessão com o nome "Upper A" será apagada/);
  });
});
