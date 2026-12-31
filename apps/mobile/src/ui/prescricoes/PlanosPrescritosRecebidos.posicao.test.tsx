import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { type AcoesPlanosPrescritos, PlanosPrescritosRecebidos } from './PlanosPrescritosRecebidos';
import { prescricaoText } from './prescricaoText';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const FRASE = 'Seu personal definiu que você continua no bloco Força, semana 2.';
const plano = (over: object) => ({
  id: 'p', vinculoId: 'v', nomePersonal: 'Marina', versao: 2, publicadoEm: '2026-12-31T10:00:00.000Z', nome: 'Ciclo',
  blocos: [], situacao: 'atualizacao' as const, ...over,
});

async function abrir(over: object) {
  const usar = vi.fn(async () => undefined);
  const api = { recebidos: vi.fn(async () => ({ planos: [plano(over)], guardados: [] })), usar } as unknown as AcoesPlanosPrescritos;
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<PlanosPrescritosRecebidos api={api} hoje={() => new Date(2027, 1, 10)} />); });
  const textoDe = (n: ReactTestInstance) => n.findAll((t) => (t.type as unknown) === 'Text').map((t) => [t.props.children].flat().join('')).join('');
  const tocar = async (rotulo: string) => {
    const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable').find((n) => textoDe(n) === rotulo)!;
    await act(async () => { await botao.props.onPress(); });
  };
  await tocar('Planos do personal');
  await tocar(`${prescricaoText['pt-BR'].aplicarAtualizacaoDoPlano} · Ciclo`);
  return { usar, tocar, textos: () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')) };
}

describe('aluno aplica a versão com posição definida', () => {
  it('vê onde continua ao confirmar e depois de aplicar', async () => {
    const tela = await abrir({ continuaEm: { bloco: 'Força', semana: 2 } });
    expect(tela.textos()).toContain(FRASE);
    expect(tela.textos()).toContain(prescricaoText['pt-BR'].avisoAtualizacaoComPosicao);
    await tela.tocar(prescricaoText['pt-BR'].confirmarAtualizacaoDoPlano);
    expect(tela.usar).toHaveBeenCalledTimes(1);
    expect(tela.textos()).toEqual(expect.arrayContaining([prescricaoText['pt-BR'].planoTrocado, FRASE]));
  });

  it('sem posição, o aviso é o de sempre', async () => {
    const tela = await abrir({});
    expect(tela.textos()).toContain(prescricaoText['pt-BR'].avisoAtualizacaoDoPlano);
    await tela.tocar(prescricaoText['pt-BR'].confirmarAtualizacaoDoPlano);
    expect(tela.textos().join()).not.toContain('Seu personal definiu');
  });

  it('a frase existe em inglês com os mesmos campos', () => {
    expect(prescricaoText['en-US'].personalDefiniuPosicao).toContain('{bloco}');
    expect(prescricaoText['en-US'].personalDefiniuPosicao).toContain('{semana}');
  });
});
