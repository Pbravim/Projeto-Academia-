import type { AvaliacaoTreinoIaConcluida, ExercicioDePrescricao, PrescricaoRecebida, PropostaAlteracaoIa } from '@academia/contracts';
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

const supino: ExercicioDePrescricao = { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10 } };
const prancha: ExercicioDePrescricao = { id: 'prancha', nome: 'Prancha', tipo: 'hold', recomendacao: { duracaoSegundos: 30 } };
const rosca: ExercicioDePrescricao = { id: 'rosca', nome: 'Rosca direta', tipo: 'reps_load', recomendacao: { cargaKg: 10 } };
const remada = { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' as const };

const ficha = (exercicios: ExercicioDePrescricao[]): PrescricaoRecebida => ({
  id: 'ficha-a', vinculoId: 'v', autor: { id: 'p', nome: 'Personal' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 1,
  publicadaEm: '2026-12-20T12:00:00.000Z', exercicios,
});
const proposta = (numero: number, extra: Partial<PropostaAlteracaoIa>): PropostaAlteracaoIa => ({
  numero, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'adicionar', justificativa: 'Motivo.', estado: 'pendente', ...extra,
});
const adicao = (numero = 1) => proposta(numero, { novoExercicio: remada });
const relatorio = (propostas: PropostaAlteracaoIa[]): AvaliacaoTreinoIaConcluida => ({
  id: 'av', vinculoId: 'v', estado: 'relatorio', concluidaEm: '2026-12-20T12:00:00.000Z', pontosFortes: ['Ok.'], problemas: [], propostas,
});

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

/** Fichas devolvidas a cada consulta, em ordem; a última se repete. */
async function comRelatorio(propostas: PropostaAlteracaoIa[], fichas: Array<ExercicioDePrescricao[] | Error>, locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  idioma.atual = locale;
  const fila = [...fichas];
  const api = {
    vinculosPublicaveis: vi.fn(async () => [{ id: 'v', aluno: { id: 'a', nome: 'Ana' }, emailAluno: 'ana@example.test' }]),
    doVinculo: vi.fn(async () => {
      const proxima = fila.length > 1 ? fila.shift()! : fila[0];
      if (proxima instanceof Error) throw proxima;
      return [ficha(proxima)];
    }),
    planosPublicados: vi.fn(async () => []), catalogo: vi.fn(async () => []),
  };
  const decidir = vi.fn<AvaliacaoIaClient['decidir']>(async (_id, numero) => relatorio(
    propostas.map((item) => item.numero === numero ? { ...item, estado: 'aprovada' } : item),
  ));
  const ia: AvaliacaoIaClient = { avaliar: vi.fn(async () => relatorio(propostas)), recentes: vi.fn(async () => []), decidir };
  await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api as unknown as PrescricoesApi} avaliacaoIa={ia} />); });
  const t = avaliacaoIaText[locale];
  const p = prescricaoText[locale];
  await tocar(p.publicar);
  await tocar('Ana · ana@example.test');
  await tocar(t.abrir);
  await tocar(t.avaliar);
  return { api, decidir, t, p };
}
/** Nomes listados no aviso: os textos entre a dica e o primeiro botão. */
const listados = (p: (typeof prescricaoText)['pt-BR']) => {
  const linhas = textos();
  const inicio = linhas.indexOf(p.faltaNoEnvioDica);
  return inicio < 0 ? [] : linhas.slice(inicio + 1, linhas.indexOf(p.voltar, inicio));
};

describe('aprovar proposta da IA que deixa exercício sem séries, repetições e duração', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s: avisa antes de aprovar; voltar não envia nada; publicar assim mesmo aprova', async (locale) => {
    const { decidir, t, p } = await comRelatorio([adicao()], [[supino, prancha]], locale);
    await tocar(t.aprovar(1));

    expect(textos()).toEqual(expect.arrayContaining([p.faltaNoEnvioTitulo, p.faltaNoEnvioDica]));
    expect(listados(p)).toEqual(['Remada curvada']);
    expect(decidir).not.toHaveBeenCalled();
    expect(textos()).not.toContain(t.decidindo);

    // Há um "Voltar" no topo da tela; o do aviso é o último.
    await act(async () => { await nos('Pressable').filter((node) => rotulo(node) === p.voltar).at(-1)!.props.onPress(); });
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    expect(decidir).not.toHaveBeenCalled();
    expect(botao(t.rejeitar(1))).toBeDefined();

    await tocar(t.aprovar(1));
    await tocar(p.publicarAssimMesmo);
    expect(decidir.mock.calls).toEqual([['av', 1, 'aprovar']]);
    expect(textos()).toContain(t.aprovada);
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
  });

  it('toque duplo em publicar assim mesmo aprova uma única vez', async () => {
    const { decidir, t, p } = await comRelatorio([adicao()], [[supino]]);
    await tocar(t.aprovar(1));
    const publicar = botao(p.publicarAssimMesmo)!.props.onPress as () => void;
    await act(async () => { publicar(); publicar(); });
    expect(decidir).toHaveBeenCalledTimes(1);
  });

  it('depois de erro de rede o aviso zera e a próxima aprovação avisa de novo', async () => {
    const { decidir, t, p } = await comRelatorio([adicao()], [[supino]]);
    decidir.mockRejectedValueOnce(new TypeError('rede'));
    await tocar(t.aprovar(1));
    await tocar(p.publicarAssimMesmo);

    expect(textos()).toContain(t.errosDecisao.erro);
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    await tocar(t.aprovar(1));
    expect(textos()).toContain(p.faltaNoEnvioTitulo);
    expect(decidir).toHaveBeenCalledTimes(1);
  });

  it('lista a ficha resultante inteira: o que já faltava, o substituto e o ajuste só com carga', async () => {
    const substituicao = proposta(1, { tipo: 'substituir', exercicio: prancha, novoExercicio: remada });
    const ajuste = proposta(2, { tipo: 'ajustar', exercicio: supino, recomendacao: { cargaKg: 40 } });
    const { t, p } = await comRelatorio([substituicao, ajuste], [[supino, prancha, rosca]]);

    await tocar(t.aprovar(1));
    expect(listados(p)).toEqual(['Remada curvada', 'Rosca direta']);
    await tocar(t.aprovar(2));
    expect(listados(p)).toEqual(['Supino reto', 'Rosca direta']);
  });

  it.each([
    ['a proposta traz a recomendação', proposta(1, { novoExercicio: remada, recomendacao: { series: 3 } }), [supino]],
    ['a proposta remove o único sem séries', proposta(1, { tipo: 'remover', exercicio: rosca }), [supino, rosca]],
    ['o ajuste preenche o que faltava', proposta(1, { tipo: 'ajustar', exercicio: rosca, recomendacao: { repeticoes: 8 } }), [rosca]],
  ])('quando %s, aprova direto, sem consultar as fichas de novo antes', async (_, item, exercicios) => {
    const { api, decidir, t, p } = await comRelatorio([item], [exercicios]);
    const consultas = api.doVinculo.mock.calls.length;
    decidir.mockImplementationOnce(async () => {
      expect(api.doVinculo).toHaveBeenCalledTimes(consultas);
      return relatorio([{ ...item, estado: 'aprovada' }]);
    });
    await tocar(t.aprovar(1));
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    expect(decidir).toHaveBeenCalledTimes(1);
  });

  it('recusar a proposta nunca mostra o aviso', async () => {
    const { decidir, t, p } = await comRelatorio([adicao()], [[rosca]]);
    await tocar(t.rejeitar(1));
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    expect(decidir.mock.calls).toEqual([['av', 1, 'rejeitar']]);
  });

  it('a segunda aprovação usa a ficha recarregada depois da primeira', async () => {
    const ajuste = proposta(1, { tipo: 'ajustar', exercicio: rosca, recomendacao: { series: 3 } });
    const segunda = proposta(2, { tipo: 'remover', exercicio: supino });
    const { decidir, t, p } = await comRelatorio([ajuste, segunda], [[supino, rosca], [supino, { ...rosca, recomendacao: { series: 3 } }]]);

    await tocar(t.aprovar(1));
    await tocar(t.aprovar(2));
    expect(textos()).not.toContain(p.faltaNoEnvioTitulo);
    expect(decidir).toHaveBeenCalledTimes(2);
  });

  it('sem conseguir ler a ficha, avisa ao menos pelo exercício que a proposta traz', async () => {
    const { decidir, t, p } = await comRelatorio([adicao()], [new Error('fora')]);
    await tocar(t.aprovar(1));
    expect(listados(p)).toEqual(['Remada curvada']);
    expect(decidir).not.toHaveBeenCalled();
  });
});
