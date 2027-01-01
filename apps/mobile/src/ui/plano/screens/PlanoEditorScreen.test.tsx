import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { Plano } from '../../../domain/plano/entities/Plano';
import { type RascunhoPlano, semanaVazia } from '../presenters/rascunhoPlano';

import { PlanoEditorScreen } from './PlanoEditorScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  ScrollView: host('ScrollView'), Modal: host('Modal'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  useLocale: () => 'pt-BR',
}));

const plano: Plano = {
  id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b1',
  blocos: [{ id: 'b1', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
};
const treinos = [{ id: 'tr-a', name: 'Lower A' }, { id: 'tr-b', name: 'Upper A' }];

async function render(over: Partial<Parameters<typeof PlanoEditorScreen>[0]> = {}) {
  const props = {
    plano, semanas: { b1: { ...semanaVazia(), seg: 'tr-a' } }, treinos, blocoAtualId: 'b1',
    onSalvar: vi.fn(async () => undefined), onVoltar: vi.fn(), ...over,
  };
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(createElement(PlanoEditorScreen, props)); });
  return { renderer, props };
}

const porTestId = (r: ReactTestRenderer, id: string) => r.root.find((n) => (n.type as unknown) === 'Pressable' && n.props.testID === id);
const blocos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'View' && String(n.props.testID).startsWith('bloco-'));
const textos = (n: ReactTestInstance) => n.findAll((x) => (x.type as unknown) === 'Text').map((x) => x.props.children);
const tocar = async (n: ReactTestInstance) => { await act(async () => { await (n.props as { onPress: () => unknown }).onPress(); }); };

describe('PlanoEditorScreen', () => {
  it('abre com o bloco do plano e a semana em uso; plano de um bloco sem fim não pede data', async () => {
    const { renderer } = await render();
    expect(blocos(renderer)).toHaveLength(1);
    expect(textos(blocos(renderer)[0])).toContain('LOW');
    expect(textos(renderer.root)).toContain('plano.editor.totalSemFim');
    expect(textos(renderer.root)).not.toContain('plano.editor.inicioLabel');
  });

  it('adicionar bloco passa a pedir a data de início e mostra o total do ciclo', async () => {
    const { renderer } = await render();
    await tocar(porTestId(renderer, 'adicionar-bloco'));
    expect(blocos(renderer)).toHaveLength(2);
    expect(textos(renderer.root)).toContain('plano.editor.inicioLabel');
    expect(textos(renderer.root)).toContain('plano.editor.totalSemanas:{"count":8}');
  });

  it('modelo pronto troca os blocos', async () => {
    const { renderer } = await render();
    await tocar(porTestId(renderer, 'modelo-4+1'));
    expect(blocos(renderer)).toHaveLength(2);
    expect(textos(renderer.root)).toContain('plano.editor.totalSemanas:{"count":5}');
  });

  it('escolher o treino de um dia muda a semana do bloco', async () => {
    const { renderer } = await render();
    const terca = blocos(renderer)[0].find((n) => (n.type as unknown) === 'Pressable' && String(n.props.accessibilityLabel).startsWith('treinos.plano.dia.ter'));
    await tocar(terca);
    // O fundo e a folha do modal também contêm o texto: a opção é o Pressable mais interno.
    const opcao = renderer.root.findAll((n) => (n.type as unknown) === 'Pressable' && textos(n).includes('Upper A')).at(-1)!;
    await tocar(opcao);
    expect(textos(blocos(renderer)[0])).toContain('UPP');
    expect(renderer.root.findAll((n) => (n.type as unknown) === 'Modal')).toHaveLength(0);
  });

  it('salvar entrega o rascunho e volta', async () => {
    const { renderer, props } = await render();
    await tocar(porTestId(renderer, 'adicionar-bloco'));
    await tocar(porTestId(renderer, 'salvar-plano'));

    expect(props.onSalvar).toHaveBeenCalledTimes(1);
    const rascunho = (vi.mocked(props.onSalvar).mock.calls[0] as unknown as [RascunhoPlano])[0];
    expect(rascunho.blocos.map((b) => [b.id, b.semanas])).toEqual([['b1', 4], [null, 4]]);
    expect(props.onVoltar).toHaveBeenCalledTimes(1);
  });

  it('estrutura inválida mostra o erro e não salva', async () => {
    const { renderer, props } = await render();
    const nome = renderer.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === 'plano.editor.nomeLabel');
    await act(async () => { (nome.props as { onChangeText: (v: string) => void }).onChangeText('  '); });
    await tocar(porTestId(renderer, 'salvar-plano'));

    expect(props.onSalvar).not.toHaveBeenCalled();
    expect(textos(renderer.root)).toContain('plano.editor.errors.nome-do-plano');
  });

  it('falha ao salvar mantém a tela aberta com a mensagem', async () => {
    const { renderer, props } = await render({ onSalvar: vi.fn(async () => { throw new Error('db'); }) });
    await tocar(porTestId(renderer, 'salvar-plano'));
    expect(props.onVoltar).not.toHaveBeenCalled();
    expect(textos(renderer.root)).toContain('plano.editor.errors.salvar');
  });
});
