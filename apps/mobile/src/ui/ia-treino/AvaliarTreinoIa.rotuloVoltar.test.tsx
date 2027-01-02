import type { AvaliacaoTreinoIaConcluida, PrescricaoRecebida } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { prescricaoText } from '../prescricoes/prescricaoText';
import { PublicarPrescricao } from '../prescricoes/PublicarPrescricao';

import { avaliacaoIaText } from './avaliacaoIaText';
import type { AvaliacaoIaClient } from './AvaliarTreinoIa';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => { ui?.unmount(); });
  ui = undefined;
  idioma.atual = 'pt-BR';
});
const nos = (tipo: string) => ui!.root.findAll((node) => String(node.type) === tipo);
const textos = () => nos('Text').map(({ props }) => [props.children].flat().join(''));
const rotulo = (node: ReactTestInstance) => node.findAll((filho) => String(filho.type) === 'Text')
  .map(({ props }) => [props.children].flat().join('')).join('');
const botao = (nome: string) => nos('Pressable').find((node) => rotulo(node) === nome);
const tocar = async (nome: string) => {
  expect(botao(nome), `botão "${nome}"`).toBeDefined();
  await act(async () => { await botao(nome)!.props.onPress(); });
};

const ficha: PrescricaoRecebida = {
  id: 'ficha-a', vinculoId: 'v', autor: { id: 'p', nome: 'Personal' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 1,
  publicadaEm: '2026-12-20T12:00:00.000Z', exercicios: [{ id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3 } }],
};
const relatorio: AvaliacaoTreinoIaConcluida = {
  id: 'av', vinculoId: 'v', estado: 'relatorio', concluidaEm: '2026-12-20T12:00:00.000Z', pontosFortes: ['Ok.'], problemas: [],
  propostas: [{
    numero: 1, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'adicionar', justificativa: 'Motivo.', estado: 'pendente',
    novoExercicio: { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' },
  }],
};

describe('aviso antes de aprovar a proposta da IA: o botão diz só "Voltar"', () => {
  it.each([['pt-BR', 'Voltar'], ['en-US', 'Back']] as const)('em %s o rótulo é "%s" e só fecha o aviso', async (locale, esperado) => {
    idioma.atual = locale;
    const api = {
      vinculosPublicaveis: vi.fn(async () => [{ id: 'v', aluno: { id: 'a', nome: 'Ana' }, emailAluno: 'ana@example.test' }]),
      doVinculo: vi.fn(async () => [ficha]), planosPublicados: vi.fn(async () => []), catalogo: vi.fn(async () => []),
    };
    const decidir = vi.fn<AvaliacaoIaClient['decidir']>(async () => relatorio);
    const ia: AvaliacaoIaClient = { avaliar: vi.fn(async () => relatorio), recentes: vi.fn(async () => []), decidir };
    await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api as unknown as PrescricoesApi} avaliacaoIa={ia} />); });
    const t = avaliacaoIaText[locale];
    const p = prescricaoText[locale];
    await tocar(p.publicar);
    await tocar('Ana · ana@example.test');
    await tocar(t.abrir);
    await tocar(t.avaliar);
    await tocar(t.aprovar(1));

    expect(textos()).toContain(p.faltaNoEnvioTitulo);
    expect(textos()).not.toContain(p.voltarEPreencher);
    // O botão do aviso é o que vem logo antes de "publicar assim mesmo".
    const botoes = nos('Pressable').map(rotulo);
    expect(botoes[botoes.indexOf(p.publicarAssimMesmo) - 1]).toBe(esperado);

    // O topo da tela também tem um "Voltar" (sai do aluno): toca-se o do aviso pela posição.
    const doAviso = nos('Pressable')[botoes.indexOf(p.publicarAssimMesmo) - 1];
    await act(async () => { doAviso.props.onPress(); });
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    expect(botao(t.aprovar(1))).toBeDefined();
    expect(decidir).not.toHaveBeenCalled();
  });
});
