import type { AtualizarPrescricao, ExercicioDePrescricao, PrescricaoRecebida, PublicarPrescricao as Publicacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { semSeriesNemRepeticoes } from '../../application/prescricoes/semSeriesNemRepeticoes';
import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { ItensDaFicha } from './FichaDoAluno';
import { prescricaoText } from './prescricaoText';
import { ResumoFicha } from './PrescricaoUi';
import { PublicarPrescricao } from './PublicarPrescricao';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const texto = prescricaoText['pt-BR'];
const ficha = (exercicios: ExercicioDePrescricao[]): PrescricaoRecebida => ({
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 1,
  publicadaEm: '2026-12-10T12:00:00.000Z', exercicios,
});
const vazio: ExercicioDePrescricao = { id: 'supino', nome: 'Supino', tipo: 'reps_load' };
const soCarga: ExercicioDePrescricao = { id: 'remada', nome: 'Remada', tipo: 'reps_load', recomendacao: { cargaKg: 20 } };
const completo: ExercicioDePrescricao = { id: 'prancha', nome: 'Prancha', tipo: 'hold', recomendacao: { duracaoSegundos: 30 } };

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => { ui?.unmount(); });
  ui = undefined;
});
const nos = (tipo: string) => ui!.root.findAll((node) => String(node.type) === tipo);
const textos = () => nos('Text').map(({ props }) => [props.children].flat().join(''));
const avisos = () => textos().filter((linha) => linha === texto.semSeriesNemRepeticoes).length;
const botoes = (rotulo: string) => nos('Pressable').filter((node) =>
  node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => props.children === rotulo));
const tocar = (rotulo: string) => act(async () => { await botoes(rotulo).at(-1)!.props.onPress(); });
const digitar = (rotulo: string, valor: string) => act(async () => {
  nos('TextInput').find(({ props }) => props.accessibilityLabel === rotulo)!.props.onChangeText(valor);
});
const desenhar = (elemento: React.ReactElement) => act(async () => { ui = TestRenderer.create(elemento); });

it('só carga, descanso ou método não dizem quanto fazer', () => {
  expect(semSeriesNemRepeticoes(undefined)).toBe(true);
  expect(semSeriesNemRepeticoes({})).toBe(true);
  expect(semSeriesNemRepeticoes({ series: null, repeticoes: null, duracaoSegundos: null })).toBe(true);
  for (const recomendacao of [{ series: 3 }, { repeticoes: 10 }, { duracaoSegundos: 30 }]) {
    expect(semSeriesNemRepeticoes(recomendacao)).toBe(false);
  }
});

describe('o que o aluno lê', () => {
  it('na ficha, avisa em quem não tem nada e em quem só tem carga, mantendo a carga', async () => {
    await desenhar(<ItensDaFicha ficha={ficha([vazio, soCarga, completo])} />);
    expect(avisos()).toBe(2);
    expect(textos()).toContain('20 kg');
  });

  it('no resumo da sessão o aluno também é avisado; a lista do personal não muda', async () => {
    await desenhar(<ResumoFicha paraAluno ficha={ficha([vazio, completo])} />);
    expect(avisos()).toBe(1);
    await act(async () => { ui!.update(<ResumoFicha ficha={ficha([vazio, completo])} />); });
    expect(avisos()).toBe(0);
  });
});

describe('antes de publicar', () => {
  async function preencher() {
    const api = {
      vinculosPublicaveis: vi.fn(async () => [{ id: 'v', aluno: { id: 'a', nome: 'Ana' }, emailAluno: 'ana@example.test' }]),
      doVinculo: vi.fn(async () => []), planosPublicados: vi.fn(async () => []),
      catalogo: vi.fn(async () => [{ id: 'remada', nome: 'Remada', tipo: 'reps_load' }]),
      publicar: vi.fn(async (_dados: Publicacao) => ficha([])), atualizar: vi.fn(async (_id: string, _dados: AtualizarPrescricao) => ficha([])),
    };
    await desenhar(<PublicarPrescricao api={api as unknown as PrescricoesApi} />);
    await tocar(texto.publicar);
    await tocar('Ana · ana@example.test');
    await digitar(texto.nomeFicha, 'Treino B');
    await digitar(texto.nomeExercicio, 'remada');
    await tocar(texto.buscar);
    await tocar(`${texto.adicionar} · Remada`);
    return api;
  }

  it('lista os exercícios sem enviar, e publica assim mesmo quando o personal decide', async () => {
    const api = await preencher();
    await tocar(texto.publicar);
    expect(api.publicar).not.toHaveBeenCalled();
    expect(textos()).toEqual(expect.arrayContaining([texto.faltaNoEnvioTitulo, 'Remada']));
    await tocar(texto.publicarAssimMesmo);
    expect(api.publicar).toHaveBeenCalledOnce();
    expect(textos()).toContain(texto.publicada);
  });

  it('voltar fecha o aviso; preenchido, publica direto', async () => {
    const api = await preencher();
    await tocar(texto.publicar);
    await tocar(texto.voltarEPreencher);
    expect(textos()).not.toContain(texto.faltaNoEnvioTitulo);
    expect(api.publicar).not.toHaveBeenCalled();
    await tocar(`${texto.ajustarRecomendacoes} · Remada`);
    await digitar(`Remada · ${texto.series}`, '3');
    await tocar(texto.publicar);
    expect(textos()).not.toContain(texto.faltaNoEnvioTitulo);
    expect(api.publicar).toHaveBeenCalledOnce();
  });
});
