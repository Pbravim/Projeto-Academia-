import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { createTestDatabase } from '../../test/db-setup';

import type { FichaRecebida } from './fichaRecebida';
import { PrescricoesRecebidas } from './PrescricoesRecebidas';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));

const publicadaEm = '2026-11-28T15:00:00.000Z';
const ficha: FichaRecebida = {
  id: 'ficha-1', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'aluno', nome: 'Rafa' },
  nome: 'Treino A', versao: 1, publicadaEm,
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 8 } }],
};

let tela: ReactTestRenderer;
const textos = () => tela.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
async function tocar(rotulo: string) {
  const botao = tela.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
    node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => props.children === rotulo));
  expect(botao, rotulo).toBeDefined();
  await act(async () => { botao!.props.onPress(); });
}
async function montar(remota: FichaRecebida) {
  const api = new PrescricoesOffline(new SQLitePrescricoesLocais(createTestDatabase()), () => 'aluno', () => ({
    recebidas: async () => [remota], consultar: async () => remota, historico: async () => [], iniciar: vi.fn(), sincronizar: vi.fn(),
    arquivar: async (_id: string, arquivada: boolean) => ({ ...remota, arquivada, estadoRev: 1 }),
  }), () => Date.parse(publicadaEm), undefined, async () => new Map([['supino', ['Peito']]]));
  const conta = { email: 'aluno', accountId: 'aluno', subscribe: () => () => {} };
  await act(async () => { tela = TestRenderer.create(<PrescricoesRecebidas api={api} conta={conta as never} />); });
  await tocar('Fichas recebidas');
}

afterEach(async () => { await act(async () => tela.unmount()); });

describe('fichas recebidas redesenhadas', () => {
  it('anuncia a ficha nova com data, autor e conteúdo, e tira o aviso depois de aberta', async () => {
    await montar(ficha);
    expect(textos()).toEqual(expect.arrayContaining(['Ficha nova', 'Peito · 1 exercício · 4 séries', 'Enviada em 28/11/2026 por Marina']));
    expect(textos()).toContain('Ficha nova · Treino A');
    await tocar('Treino A');
    await tocar('Voltar');
    expect(textos()).toContain('Treino A');
    expect(textos()).not.toContain('Iniciar sessão');
    expect(textos()).not.toContain('Ficha nova');
  });

  it('diz o nome do personal uma vez só ao leitor de tela', async () => {
    await montar(ficha);
    const rotulos = tela.root.findAll((node) => String(node.type) === 'Pressable').map(({ props }) => String(props.accessibilityLabel ?? ''));
    const cartao = rotulos.find((rotulo) => rotulo.includes('Peito'))!;
    expect(cartao).toMatch(/^Treino A\. /);
    expect(cartao.split('Marina')).toHaveLength(2);
  });

  it('abre o detalhe com iniciar antes dos exercícios e arquivar no fim, sem o nome do próprio aluno', async () => {
    await montar(ficha);
    await tocar('Treino A');
    const lidos = textos();
    const ordem = ['Ficha do personal', 'Versão 1', 'Iniciar sessão', 'Supino', 'Histórico desta ficha', 'Arquivar ficha'].map((item) => lidos.indexOf(item));
    expect(ordem).not.toContain(-1);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    expect(lidos.join('\n')).not.toContain('Rafa');
    expect(lidos.filter((item) => item.startsWith('Voltar'))).toHaveLength(1);
    await tocar('Arquivar ficha');
    expect(textos()).toEqual(expect.arrayContaining(['Ficha arquivada', 'Restaurar ficha']));
    expect(textos()).not.toContain('Iniciar sessão');
  });

  it('mostra para que serve e o período quando a ficha os traz, na lista e no detalhe', async () => {
    await montar({ ...ficha, objetivo: 'Ganhar força no supino', vigenciaInicio: '2020-01-05', vigenciaFim: '2020-02-01' });
    const esperados = ['Ganhar força no supino', 'De 05/01/2020 a 01/02/2020'];
    expect(textos()).toEqual(expect.arrayContaining(esperados));
    await tocar('Treino A');
    expect(textos()).toEqual(expect.arrayContaining([...esperados, 'Para que serve']));
  });
});
