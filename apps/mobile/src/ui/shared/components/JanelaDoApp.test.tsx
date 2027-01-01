import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AreaSeguraContext } from '../areaSegura';

import { JanelaDoApp } from './JanelaDoApp';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  Modal: host('Modal'), View: host('View'), Text: host('Text'), Pressable: host('Pressable'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

let tela: ReactTestRenderer;
const montar = (janela: ReactElement) => act(async () => {
  tela = TestRenderer.create(<AreaSeguraContext.Provider value={{ top: 30, bottom: 20 }}>{janela}</AreaSeguraContext.Provider>);
});
const estilo = (node: ReactTestInstance) => Object.assign({}, ...[node.props.style].flat().filter(Boolean)) as Record<string, unknown>;
const faixas = () => tela.root.findAll((node) => String(node.type) === 'View').map(estilo).filter((s) => s.backgroundColor === 'tabBar');

afterEach(async () => { await act(async () => tela.unmount()); });

describe('JanelaDoApp', () => {
  it('põe o conteúdo entre as faixas escuras do app, que cobrem a barra de status e a área de gestos', async () => {
    await montar(<JanelaDoApp titulo="Medidas" voltar="← Voltar" onVoltar={vi.fn()} rodape={createElement('Campo')}>{createElement('Conteudo')}</JanelaDoApp>);
    const [janela, topo, rodape] = faixas();
    expect(janela).toMatchObject({ paddingTop: 30, paddingBottom: 24 });
    expect(topo.paddingTop).toBe(6);
    expect(rodape).toMatchObject({ paddingHorizontal: 12, paddingTop: 6 });
    expect(tela.root.findByType('Modal').props).toMatchObject({ statusBarTranslucent: true, navigationBarTranslucent: true });
  });

  it('sai pelo botão do topo e pelo voltar do Android, com uma seta só', async () => {
    const sair = vi.fn();
    await montar(<JanelaDoApp titulo="Medidas" voltar="← Voltar" onVoltar={sair}>{null}</JanelaDoApp>);
    expect(tela.root.findAllByType('Text').map(({ props }) => props.children)).toEqual(['Voltar', 'Medidas']);
    await act(async () => { tela.root.findByType('Pressable').props.onPress(); });
    await act(async () => { tela.root.findByType('Modal').props.onRequestClose(); });
    expect(sair).toHaveBeenCalledTimes(2);
  });

  it('sem título nem botão mantém só as faixas', async () => {
    await montar(<JanelaDoApp onVoltar={vi.fn()}>{null}</JanelaDoApp>);
    expect(tela.root.findAllByType('Text')).toHaveLength(0);
    expect(faixas()).toHaveLength(3);
  });

  it('prende o leitor de tela na janela inteira, com o topo e o rodapé', async () => {
    await montar(<JanelaDoApp titulo="Medidas" voltar="← Voltar" onVoltar={vi.fn()} rodape={createElement('Campo')}>{createElement('Conteudo')}</JanelaDoApp>);
    const modais = tela.root.findAll((node) => String(node.type) === 'View' && Boolean(node.props.accessibilityViewIsModal));
    expect(modais).toHaveLength(1);
    for (const parte of ['Pressable', 'Conteudo', 'Campo']) expect(modais[0].findAllByType(parte as never), parte).toHaveLength(1);
  });
});
