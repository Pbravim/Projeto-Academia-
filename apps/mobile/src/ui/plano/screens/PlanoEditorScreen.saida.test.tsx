import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { Plano } from '../../../domain/plano/entities/Plano';
import { semanaVazia } from '../presenters/rascunhoPlano';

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
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const plano: Plano = {
  id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b1',
  blocos: [{ id: 'b1', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
};
const treinos = [{ id: 'tr-a', name: 'Lower A' }, { id: 'tr-b', name: 'Lower B' }];

async function render() {
  const onVoltar = vi.fn();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(PlanoEditorScreen, {
      plano, semanas: { b1: { ...semanaVazia(), seg: 'tr-a', qua: 'tr-b' } }, treinos, blocoAtualId: 'b1',
      onSalvar: vi.fn(async () => undefined), onVoltar,
    }));
  });
  return { renderer, onVoltar };
}

const botoes = (r: ReactTestRenderer, id: string) => r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.testID === id);
const tocar = async (r: ReactTestRenderer, id: string) => {
  await act(async () => { await (botoes(r, id)[0].props as { onPress: () => unknown }).onPress(); });
};
const textos = (r: ReactTestRenderer) => r.root.findAll((x) => (x.type as unknown) === 'Text').map((x) => x.props.children);

describe('PlanoEditorScreen — sair do editor', () => {
  it('sem mudanças, Voltar sai direto', async () => {
    const { renderer, onVoltar } = await render();
    await tocar(renderer, 'voltar-plano');
    expect(onVoltar).toHaveBeenCalledTimes(1);
    expect(botoes(renderer, 'descartar-plano')).toHaveLength(0);
  });

  it('com mudanças, Voltar pede confirmação antes de descartar', async () => {
    const { renderer, onVoltar } = await render();
    await tocar(renderer, 'adicionar-bloco');
    await tocar(renderer, 'voltar-plano');
    expect(onVoltar).not.toHaveBeenCalled();
    expect(textos(renderer)).toContain('plano.editor.sairSemSalvar');

    await tocar(renderer, 'continuar-editando');
    expect(botoes(renderer, 'descartar-plano')).toHaveLength(0);
    expect(onVoltar).not.toHaveBeenCalled();

    await tocar(renderer, 'voltar-plano');
    await tocar(renderer, 'descartar-plano');
    expect(onVoltar).toHaveBeenCalledTimes(1);
  });

  it('treinos que começam igual ganham siglas diferentes na semana do bloco', async () => {
    const { renderer } = await render();
    expect(textos(renderer)).toEqual(expect.arrayContaining(['LOA', 'LOB']));
  });
});
