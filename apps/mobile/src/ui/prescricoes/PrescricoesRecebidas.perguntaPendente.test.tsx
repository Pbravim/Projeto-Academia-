import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PerguntaPendenteContext } from '../sessao/perguntaPendente';
import { ptBR } from '../shared/i18n/translations/pt-BR';

import { FichasRecebidasModal } from './PrescricoesRecebidas';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), FlatList: host('FlatList'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Modal: host('Modal'), Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (chave: string) => chave.split('.').reduce<unknown>((no, parte) => (no as Record<string, unknown>)[parte], ptBR) as string,
}));

const ficha = {
  id: 'ficha-1', vinculoId: 'v1', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'aluno', nome: 'Rafa' }, nome: 'Treino A',
  versao: 1, publicadaEm: '2026-12-01T10:00:00.000Z', exercicios: [],
};

async function montar(pendente: boolean) {
  const acoes = { iniciar: vi.fn(async () => undefined), ativaId: async () => null, abrir: vi.fn() };
  const fechar = vi.fn();
  const api = { recebidas: async () => [ficha], consultar: async () => ficha, historico: async () => [] };
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <PerguntaPendenteContext.Provider value={() => pendente}>
        <FichasRecebidasModal api={api as never} sessaoNormal={acoes} fichaInicial="ficha-1" onClose={fechar} />
      </PerguntaPendenteContext.Provider>,
    );
  });
  const textos = (no: ReactTestInstance) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
  return {
    acoes, fechar,
    tocar: async (rotulo: string) => {
      const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable').filter((n) => textos(n).includes(rotulo)).pop()!;
      await act(async () => { await botao.props.onPress(); });
    },
  };
}

describe('iniciar a ficha com a pergunta do treino anterior sem resposta', () => {
  it('pergunta antes; "Responder agora" fecha a janela e leva à aba Sessão sem iniciar', async () => {
    const { acoes, fechar, tocar } = await montar(true);
    await tocar('Iniciar sessão');
    expect(acoes.iniciar).not.toHaveBeenCalled();
    await tocar('Responder agora');
    expect(acoes.iniciar).not.toHaveBeenCalled();
    expect(acoes.abrir).toHaveBeenCalledTimes(1);
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it('"Começar sem salvar" inicia a ficha', async () => {
    const { acoes, tocar } = await montar(true);
    await tocar('Iniciar sessão');
    await tocar('Começar sem salvar');
    expect(acoes.iniciar).toHaveBeenCalledWith('ficha-1');
    expect(acoes.abrir).toHaveBeenCalledTimes(1);
  });

  it('sem pergunta aberta, inicia direto', async () => {
    const { acoes, tocar } = await montar(false);
    await tocar('Iniciar sessão');
    expect(acoes.iniciar).toHaveBeenCalledWith('ficha-1');
  });
});
