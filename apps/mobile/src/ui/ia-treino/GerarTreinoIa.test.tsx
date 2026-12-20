import type { GeracaoTreinoIaConcluida, PrescricaoRecebida, VinculoPublicavel } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GeracaoTreinoIaApi } from '../../infrastructure/ia-treino/GeracaoTreinoIaApi';
import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { prescricaoText } from '../prescricoes/prescricaoText';
import { PublicarPrescricao } from '../prescricoes/PublicarPrescricao';

import { geracaoIaText } from './geracaoIaText';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const base = 'https://example.test/api/v1';
const vinculo: VinculoPublicavel = { id: 'vinculo-1', aluno: { id: 'aluno-1', nome: 'Ana' }, emailAluno: 'ana@example.test' };
const supino = { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' as const, recomendacao: { series: 4, repeticoes: 10, cargaKg: 40 } };
const prancha = { id: 'prancha', nome: 'Prancha', tipo: 'hold' as const, recomendacao: { series: 3, duracaoSegundos: 45 } };
const dias = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;

function geracao(extra: Partial<GeracaoTreinoIaConcluida> = {}): GeracaoTreinoIaConcluida {
  return {
    id: 'geracao-1', vinculoId: vinculo.id, tipo: 'ficha', estado: 'proposta', concluidaEm: '2026-12-20T12:00:00.000Z',
    proposta: { resumo: 'Ênfase em peito.', fichas: [{ nome: 'Treino A', exercicios: [supino] }] }, ...extra,
  };
}
const conjunto = () => geracao({ tipo: 'conjunto', proposta: {
  fichas: [{ nome: 'Treino A', exercicios: [supino] }, { nome: 'Treino B', exercicios: [prancha] }],
  plano: dias.map((dia, posicao) => ({ dia, ficha: posicao === 0 ? 0 : posicao === 2 ? 1 : null })),
} });

type Resposta = object | (() => Response);
interface Chamada { rota: string; corpo: Record<string, unknown> }

/** Servidor falso sobre `fetch`: os clientes HTTP reais do app rodam contra ele. */
function servidor(geracoes: Resposta[], recentes: GeracaoTreinoIaConcluida[] = []) {
  const chamadas: Chamada[] = [];
  const fetchFn = vi.fn<typeof fetch>(async (url, opcoes) => {
    const { pathname } = new URL(String(url));
    const rota = `${opcoes?.method ?? 'GET'} ${pathname.replace('/api/v1', '')}`;
    const corpo = opcoes?.body ? JSON.parse(String(opcoes.body)) as Record<string, unknown> : {};
    chamadas.push({ rota, corpo });
    if (rota === 'GET /prescricoes/vinculos-publicaveis') return Response.json([vinculo]);
    if (rota === `GET /prescricoes/vinculos/${vinculo.id}`) return Response.json([]);
    if (rota === 'GET /ia/treinos/geracoes') return Response.json(recentes);
    if (rota === 'POST /ia/treinos/geracoes') {
      const proxima = geracoes.shift();
      if (!proxima) throw new Error('geração inesperada');
      return typeof proxima === 'function' ? proxima() : Response.json(proxima);
    }
    if (rota === 'POST /prescricoes') {
      return Response.json({
        id: String(corpo.id), vinculoId: vinculo.id, autor: { id: 'p', nome: 'Personal' }, aluno: vinculo.aluno, nome: String(corpo.nome), versao: 1,
        publicadaEm: '2026-12-20T12:05:00.000Z', exercicios: [],
      } satisfies Partial<PrescricaoRecebida>);
    }
    if (rota === 'POST /prescricoes/propostas-plano') return Response.json({ id: corpo.id });
    throw new Error(`Rota inesperada: ${rota}`);
  });
  const token = async () => 'token';
  return {
    chamadas,
    das: (rota: string) => chamadas.filter((chamada) => chamada.rota === rota).map(({ corpo }) => corpo),
    api: new PrescricoesApi(base, token, fetchFn),
    ia: new GeracaoTreinoIaApi(base, token, fetchFn),
  };
}
const recusa = (status: number, code?: string) => () => Response.json({ statusCode: status, ...(code ? { code } : {}), message: 'x' }, { status });

let ui: ReactTestRenderer;
afterEach(async () => {
  await act(async () => { ui?.unmount(); });
  idioma.atual = 'pt-BR';
});

const textos = () => ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
const botoes = () => ui.root.findAll((node) => String(node.type) === 'Pressable');
const rotulo = (node: ReactTestInstance) => node.findAll((child) => String(child.type) === 'Text').map(({ props }) => [props.children].flat().join('')).join('');
const botao = (nome: string) => botoes().find((node) => rotulo(node) === nome);
const campo = (nome: string) => ui.root.findAll((node) => String(node.type) === 'TextInput').find(({ props }) => props.accessibilityLabel === nome);
async function tocar(nome: string) {
  expect(botao(nome), `botão "${nome}" entre: ${botoes().map(rotulo).join(' | ')}`).toBeDefined();
  await act(async () => { await botao(nome)!.props.onPress(); });
}
/** O editor repete o rótulo do botão que abre o modal ("Publicar ficha"): o do editor é o último da tela. */
async function publicarNoEditor(nome: string) {
  const ultimo = botoes().filter((node) => rotulo(node) === nome).at(-1);
  expect(ultimo, `botão "${nome}"`).toBeDefined();
  await act(async () => { await ultimo!.props.onPress(); });
}
async function digitar(nome: string, valor: string) {
  expect(campo(nome), `campo "${nome}"`).toBeDefined();
  await act(async () => { campo(nome)!.props.onChangeText(valor); });
}

/** Abre a publicação, escolhe o aluno e abre a geração com IA. */
async function abrir(mundo: ReturnType<typeof servidor>, locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  idioma.atual = locale;
  await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={mundo.api} ia={mundo.ia} />); });
  await tocar(prescricaoText[locale].publicar);
  await tocar('Ana · ana@example.test');
  await tocar(geracaoIaText[locale].abrir);
  return { t: geracaoIaText[locale], p: prescricaoText[locale] };
}

describe('gerar treino com IA', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s: pede, responde às perguntas da IA, revisa, edita e só então publica a ficha', async (locale) => {
    const mundo = servidor([{ id: 'x', estado: 'perguntas', perguntas: ['Quantos dias por semana?'] }, geracao()]);
    const { t, p } = await abrir(mundo, locale);
    expect(textos()).toEqual(expect.arrayContaining([t.aviso, t.custo, t.dados]));
    // Com a geração aberta, o editor em branco sai da tela: há um único campo de nome de ficha por vez.
    expect(campo(p.nomeFicha)).toBeUndefined();

    await digitar(t.duracao, '50');
    await digitar(t.equipamentos, ' Halteres ');
    await digitar(t.orientacoes, 'Sem impacto');
    await tocar(t.gerar);

    expect(textos()).toEqual(expect.arrayContaining([t.perguntasTitulo, t.perguntasAviso]));
    expect(botao(t.enviarRespostas)!.props.disabled).toBe(true);
    await digitar('Quantos dias por semana?', ' Três ');
    await tocar(t.enviarRespostas);

    const [primeiro, segundo] = mundo.das('POST /ia/treinos/geracoes');
    expect(primeiro).toEqual({ id: expect.any(String), vinculoId: vinculo.id, tipo: 'ficha', duracaoSessaoMinutos: 50, equipamentos: 'Halteres', orientacoes: 'Sem impacto' });
    expect(segundo).toEqual({ ...primeiro, id: expect.any(String), respostas: [{ pergunta: 'Quantos dias por semana?', resposta: 'Três' }] });
    // Responder às perguntas é OUTRO pedido: a chave de idempotência muda.
    expect(segundo.id).not.toBe(primeiro.id);

    expect(textos()).toEqual(expect.arrayContaining([t.propostaTitulo, t.propostaAviso, t.creditoUsado, 'Ênfase em peito.', 'Treino A', 'Supino reto · 4 × 10 · 40 kg']));
    // A proposta chegou e nada foi publicado: publicar depende da revisão do personal.
    expect(mundo.das('POST /prescricoes')).toEqual([]);

    await tocar(`${t.revisar} · Treino A`);
    expect(campo(p.nomeFicha)!.props.value).toBe('Treino A');
    await digitar(p.nomeFicha, 'Treino A revisado');
    await tocar(`${p.ajustarRecomendacoes} · Supino reto`);
    await digitar(`Supino reto · ${p.carga}`, '45');
    await publicarNoEditor(p.publicar);

    expect(mundo.das('POST /prescricoes')).toEqual([{
      id: expect.any(String), vinculoId: vinculo.id, nome: 'Treino A revisado', exercicioIds: ['supino'],
      recomendacoes: [{ exercicioId: 'supino', series: 4, repeticoes: 10, cargaKg: 45 }],
    }]);
    expect(textos()).toEqual(expect.arrayContaining(['Treino A revisado', t.publicada]));
    expect(botao(`${t.revisar} · Treino A`)).toBeUndefined();
  });

  it('o conjunto: publica uma ficha, descarta a outra e envia o plano semanal revisado só com a publicada', async () => {
    const mundo = servidor([conjunto()]);
    const { t, p } = await abrir(mundo);
    await tocar(t.tipoConjunto);
    expect(botao(`${t.tipoConjunto} · ${t.selecionado}`)).toBeDefined();
    await digitar(t.disponibilidade, '2');
    await tocar(t.gerar);

    expect(mundo.das('POST /ia/treinos/geracoes')).toEqual([{ id: expect.any(String), vinculoId: vinculo.id, tipo: 'conjunto', disponibilidadeDias: 2 }]);
    expect(textos()).toEqual(expect.arrayContaining([
      t.planoTitulo, 'treinos.plano.dia.seg · Treino A', 'treinos.plano.dia.ter · ' + t.descanso, 'treinos.plano.dia.qua · Treino B', t.planoPendente,
    ]));
    // Enquanto há ficha por revisar, o plano não pode ser enviado.
    expect(botao(p.enviarPlano)).toBeUndefined();

    await tocar(`${t.revisar} · Treino A`);
    await publicarNoEditor(p.publicar);
    expect(textos()).toContain(t.planoPendente);
    await tocar(`${t.descartar} · Treino B`);
    expect(textos()).toEqual(expect.arrayContaining([t.descartada]));
    expect(textos()).not.toContain(t.planoPendente);

    // O plano abre preenchido com a proposta; o dia da ficha descartada virou descanso.
    expect(botao('treinos.plano.dia.seg · Treino A')).toBeDefined();
    expect(botao(`treinos.plano.dia.qua · ${p.diaDescanso}`)).toBeDefined();
    await tocar(p.enviarPlano);

    const [publicada] = mundo.das('POST /prescricoes');
    expect(mundo.das('POST /prescricoes')).toHaveLength(1);
    expect(mundo.das('POST /prescricoes/propostas-plano')).toEqual([{
      id: expect.any(String), vinculoId: vinculo.id, dias: dias.map((dia) => ({ dia, prescricaoId: dia === 'seg' ? publicada.id : null })),
    }]);
    expect(textos()).toContain(p.propostaEnviada);
  });

  it('descartando todas as fichas não sobra plano para enviar', async () => {
    const mundo = servidor([conjunto()]);
    const { t, p } = await abrir(mundo);
    await tocar(t.gerar);
    await tocar(`${t.descartar} · Treino A`);
    await tocar(`${t.descartar} · Treino B`);
    expect(textos()).toContain(t.planoSemFichas);
    expect(botao(p.enviarPlano)).toBeUndefined();
    expect(mundo.das('POST /prescricoes')).toEqual([]);
  });

  it('sair da revisão sem publicar mantém a ficha por revisar', async () => {
    const mundo = servidor([geracao()]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    await tocar(`${t.revisar} · Treino A`);
    await tocar(t.fecharRevisao);
    expect(botao(`${t.revisar} · Treino A`)).toBeDefined();
    expect(mundo.das('POST /prescricoes')).toEqual([]);
  });

  it.each([
    [403, 'COTA_IA_SEM_ASSINATURA_VIGENTE', 'semAssinatura'],
    [403, 'COTA_IA_SEM_CREDITO', 'semCredito'],
    [409, 'GERACAO_IA_EM_ANDAMENTO', 'emAndamento'],
    [503, 'IA_INDISPONIVEL', 'indisponivel'],
    [403, 'VINCULO_EM_CONSULTA', 'emConsulta'],
    [403, 'ASSINATURA_EM_CONSULTA', 'emConsulta'],
    [409, 'GERACAO_IA_ID_REUTILIZADO', 'idReutilizado'],
    [404, undefined, 'vinculoEncerrado'],
    [400, undefined, 'pedidoInvalido'],
    [500, undefined, 'erro'],
    [403, 'CODIGO_DESCONHECIDO', 'erro'],
  ] as const)('recusa %s %s mostra o motivo "%s" e deixa tentar de novo', async (status, code, motivo) => {
    const mundo = servidor([recusa(status, code)]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    expect(textos()).toContain(t.erros[motivo]);
    expect(botao(t.tentar)!.props.disabled).toBe(false);
  });

  it('tentar de novo repete o MESMO pedido (mesmo id); mudar um campo faz outro pedido', async () => {
    const mundo = servidor([recusa(503, 'IA_INDISPONIVEL'), recusa(503, 'IA_INDISPONIVEL'), geracao()]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    await tocar(t.tentar);
    await digitar(t.equipamentos, 'Barra');
    expect(botao(t.gerar)).toBeDefined();
    await tocar(t.gerar);

    const [primeiro, segundo, terceiro] = mundo.das('POST /ia/treinos/geracoes');
    expect(segundo.id).toBe(primeiro.id);
    expect(terceiro.id).not.toBe(primeiro.id);
    expect(terceiro.equipamentos).toBe('Barra');
    expect(textos()).toContain(t.propostaTitulo);
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s cada recusa tem texto próprio, diferente do erro genérico de conexão', (locale) => {
    const { erro, ...proprios } = geracaoIaText[locale].erros;
    expect(new Set([erro, ...Object.values(proprios)]).size).toBe(Object.keys(proprios).length + 1);
    expect(geracaoIaText[locale].erros.emAndamento).toMatch(locale === 'pt-BR' ? /em andamento.*alguns minutos/ : /being generated.*few minutes/);
  });

  it('falha de rede (sem resposta do servidor) segue com o texto de conexão e o mesmo id', async () => {
    const mundo = servidor([() => { throw new TypeError('Network request failed'); }, geracao()]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    expect(textos()).toContain(t.erros.erro);
    await tocar(t.tentar);
    const [primeiro, segundo] = mundo.das('POST /ia/treinos/geracoes');
    expect(segundo.id).toBe(primeiro.id);
  });

  it('geração em andamento (409) mantém o id: a nova tentativa é o MESMO pedido e não gasta outro crédito', async () => {
    const mundo = servidor([recusa(409, 'GERACAO_IA_EM_ANDAMENTO'), geracao()]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    expect(textos()).toContain(t.erros.emAndamento);
    await tocar(t.tentar);
    const [primeiro, segundo] = mundo.das('POST /ia/treinos/geracoes');
    expect(segundo.id).toBe(primeiro.id);
    expect(textos()).toContain(t.propostaTitulo);
  });

  it.each([[400, undefined], [409, 'GERACAO_IA_ID_REUTILIZADO']] as const)('recusa %s %s troca o id: tentar de novo não repete para sempre o pedido recusado', async (status, code) => {
    const mundo = servidor([recusa(status, code), geracao()]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    await tocar(t.tentar);
    const [primeiro, segundo] = mundo.das('POST /ia/treinos/geracoes');
    expect(segundo.id).not.toBe(primeiro.id);
    expect(textos()).toContain(t.propostaTitulo);
  });

  it('perguntas com o mesmo texto são campos separados, cada um com a sua resposta', async () => {
    const mundo = servidor([{ id: 'x', estado: 'perguntas', perguntas: ['Qual?', 'Qual?'] }, geracao()]);
    const { t } = await abrir(mundo);
    const avisos = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await tocar(t.gerar);

    const campos = ui.root.findAll((node) => String(node.type) === 'TextInput').filter(({ props }) => props.accessibilityLabel === 'Qual?');
    expect(campos).toHaveLength(2);
    await act(async () => { campos[0].props.onChangeText('Primeira'); });
    expect(botao(t.enviarRespostas)!.props.disabled).toBe(true);
    await act(async () => { campos[1].props.onChangeText('Segunda'); });
    await tocar(t.enviarRespostas);

    expect(mundo.das('POST /ia/treinos/geracoes')[1].respostas).toEqual([{ pergunta: 'Qual?', resposta: 'Primeira' }, { pergunta: 'Qual?', resposta: 'Segunda' }]);
    // O React avisa no console quando duas chaves se repetem.
    expect(avisos.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    avisos.mockRestore();
  });

  it('as respostas se acumulam a cada rodada de perguntas', async () => {
    const mundo = servidor([
      { id: 'x', estado: 'perguntas', perguntas: ['Primeira?'] }, { id: 'y', estado: 'perguntas', perguntas: ['Segunda?'] }, geracao(),
    ]);
    const { t } = await abrir(mundo);
    await tocar(t.gerar);
    await digitar('Primeira?', 'Um');
    await tocar(t.enviarRespostas);
    await digitar('Segunda?', 'Dois');
    await tocar(t.enviarRespostas);

    expect(mundo.das('POST /ia/treinos/geracoes')[2].respostas).toEqual([{ pergunta: 'Primeira?', resposta: 'Um' }, { pergunta: 'Segunda?', resposta: 'Dois' }]);
  });

  it.each([
    ['disponibilidade', '8'], ['disponibilidade', '0'], ['duracao', '4'], ['duracao', '601'], ['duracao', '4x'],
  ] as const)('%s "%s" fora da faixa bloqueia o pedido', async (qual, valor) => {
    const mundo = servidor([]);
    const { t } = await abrir(mundo);
    await digitar(t[qual], valor);
    expect(botao(t.gerar)!.props.disabled).toBe(true);
    expect(mundo.das('POST /ia/treinos/geracoes')).toEqual([]);
  });

  it('reabre uma proposta recente já paga, sem pedir nova geração', async () => {
    const mundo = servidor([], [geracao({ id: 'antiga' })]);
    const { t } = await abrir(mundo);
    expect(textos()).toContain(t.recentesTitulo);
    await tocar(t.reabrir(new Date('2026-12-20T12:00:00.000Z').toLocaleString('pt-BR')));
    expect(textos()).toEqual(expect.arrayContaining([t.propostaTitulo, 'Treino A']));
    expect(mundo.das('POST /ia/treinos/geracoes')).toEqual([]);

    await tocar(t.novaGeracao);
    expect(botao(t.gerar)).toBeDefined();
  });

  it('cancelar fecha a geração e devolve o editor em branco', async () => {
    const mundo = servidor([]);
    const { t, p } = await abrir(mundo);
    await tocar(t.cancelar);
    expect(botao(t.abrir)).toBeDefined();
    expect(campo(p.nomeFicha)).toBeDefined();
  });

  it('sem o cliente de IA a publicação segue como antes, sem o botão de gerar', async () => {
    const mundo = servidor([]);
    await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={mundo.api} />); });
    await tocar(prescricaoText['pt-BR'].publicar);
    await tocar('Ana · ana@example.test');
    expect(botao(geracaoIaText['pt-BR'].abrir)).toBeUndefined();
    expect(campo(prescricaoText['pt-BR'].nomeFicha)).toBeDefined();
  });
});
