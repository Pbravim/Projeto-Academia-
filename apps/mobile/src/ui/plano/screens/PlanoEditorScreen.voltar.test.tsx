import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Plano } from '../../../domain/plano/entities/Plano';
import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';
import { semanaVazia } from '../presenters/rascunhoPlano';

import { PlanoEditorScreen } from './PlanoEditorScreen';

/** O voltar do Android no editor do plano faz o mesmo que o botão: pergunta antes de descartar. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  ScrollView: host('ScrollView'), Modal: host('Modal'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const plano: Plano = {
  id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b1',
  blocos: [{ id: 'b1', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
};

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const onVoltar = vi.fn();
const rolar = vi.fn();
const botoes = (id: string) => r.root.findAll((n) => n.type === ('Pressable' as never) && n.props.testID === id);
const tocar = async (id: string) => { await act(async () => { botoes(id)[0].props.onPress(); }); };
const voltar = async () => {
  let consumiu = false;
  await act(async () => { consumiu = pilha.fecharTopo(); });
  return consumiu;
};
async function montar(onSalvar = vi.fn(async () => undefined)) {
  // Os tipos locais do react-test-renderer não declaram as opções; createNodeMock fornece a ref do ScrollView.
  const criar = TestRenderer.create as (el: ReactElement, opcoes: unknown) => ReactTestRenderer;
  await act(async () => {
    r = criar(createElement(VoltarContext.Provider, { value: pilha }, createElement(PlanoEditorScreen, {
      plano, semanas: { b1: semanaVazia() }, treinos: [], blocoAtualId: 'b1', onSalvar, onVoltar,
    })), { createNodeMock: () => ({ scrollTo: rolar }) });
  });
}

beforeEach(() => {
  pilha = criarPilhaDeVoltar();
  onVoltar.mockClear();
  rolar.mockClear();
});

describe('PlanoEditorScreen — voltar do Android', () => {
  it('sem mudanças, sai direto', async () => {
    await montar();
    expect(await voltar()).toBe(true);
    expect(onVoltar).toHaveBeenCalledTimes(1);
  });

  it('com mudanças, pergunta e mostra a pergunta (ela fica no topo da tela)', async () => {
    await montar();
    await tocar('adicionar-bloco');

    expect(await voltar()).toBe(true);
    expect(onVoltar).not.toHaveBeenCalled();
    expect(botoes('descartar-plano')).toHaveLength(1);
    expect(rolar).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('com a pergunta aberta, o voltar só a fecha: nunca descarta', async () => {
    await montar();
    await tocar('adicionar-bloco');
    await voltar();
    await voltar();
    expect(botoes('descartar-plano')).toHaveLength(0);
    expect(onVoltar).not.toHaveBeenCalled();
  });

  it('enquanto salva, o voltar não sai da tela', async () => {
    await montar(vi.fn(() => new Promise<undefined>(() => undefined)));
    await tocar('adicionar-bloco');
    await tocar('salvar-plano');
    expect(await voltar()).toBe(true);
    expect(onVoltar).not.toHaveBeenCalled();
    expect(botoes('descartar-plano')).toHaveLength(0);
  });
});
