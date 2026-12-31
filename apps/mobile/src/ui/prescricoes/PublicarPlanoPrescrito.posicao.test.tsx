import type { PlanoPrescritoRecebido, PrescricaoRecebida, RelatoriosCicloDoVinculo } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PosicaoDoAlunoObrigatoriaError, PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { blocoNovo, type PlanoEmRascunho, rascunhoDoPlano } from './planoPrescritoModel';
import { mudancasNosBlocos, posicaoEscolhida, posicaoSugerida, situacaoDoAluno } from './posicaoDoAlunoModel';
import { PublicarPlanoPrescrito } from './PublicarPlanoPrescrito';
import { PublicarPrescricao } from './PublicarPrescricao';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string, params?: Record<string, unknown>) => params ? `${key}(${Object.values(params).join(',')})` : key,
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const bloco = (nome: string, semanas: number | null = 4) =>
  ({ nome, objetivo: 'livre' as const, semanas, regra: 'livre' as const, dias: [] });
const publicado: PlanoPrescritoRecebido = {
  id: 'plano-1', vinculoId: 'v', nomePersonal: 'Marina', versao: 2, publicadoEm: '2026-12-31T10:00:00.000Z', nome: 'Ciclo',
  blocos: [bloco('A'), bloco('B'), bloco('C')],
};
const faixa = (nome: string, de: number) =>
  ({ nome, objetivo: 'livre' as const, semanaInicial: de, semanaFinal: de + 3, series: 0, futuro: false, feitos: 0, previstos: 0, cumpridos: 0, percentual: null });
const relatorios = (over: object = {}): RelatoriosCicloDoVinculo => ({
  compartilhando: true,
  relatorios: [{ planoId: 'plano-1', inicio: '2027-01-04', atualizadoEm: '2027-02-09T12:00:00.000Z', blocos: [faixa('A', 1), faixa('B', 5), faixa('C', 9)], ...over } as never],
});
const HOJE = new Date(2027, 1, 10, 12);

describe('regras da posição (mesmas do painel)', () => {
  const rascunho = (): PlanoEmRascunho => rascunhoDoPlano(publicado);

  it('só remoção, mudança de lugar e de duração contam', () => {
    const igual = rascunho();
    expect(mudancasNosBlocos(publicado, { ...igual, nome: 'x', blocos: igual.blocos.map((b) => ({ ...b, nome: 'y' })) })).toEqual([]);
    expect(mudancasNosBlocos(publicado, { ...igual, blocos: [...igual.blocos, blocoNovo(4, 'Bloco')] })).toEqual([]);
    const [a, b, c] = igual.blocos;
    expect(mudancasNosBlocos(publicado, { ...igual, blocos: [b, c] }).map((m) => [m.indice, m.tipo]))
      .toEqual([[0, 'removido'], [1, 'movido'], [2, 'movido']]);
    expect(mudancasNosBlocos(publicado, { ...igual, blocos: [a, { ...b, semanas: '2' }, { ...c, semanas: '6' }] }).map((m) => m.tipo))
      .toEqual(['duracao', 'duracao']);
  });

  it('a situação vem do relatório, contada até hoje', () => {
    expect(situacaoDoAluno(relatorios(), 'plano-1', HOJE)).toMatchObject({ tipo: 'posicao', indice: 1, nome: 'B', semana: 2 });
    expect(situacaoDoAluno({ compartilhando: false, relatorios: [] }, 'plano-1', HOJE).tipo).toBe('nao-compartilha');
    expect(situacaoDoAluno(relatorios(), 'outro', HOJE).tipo).toBe('sem-relatorio');
    expect(situacaoDoAluno(relatorios({ inicio: '2027-03-01' }), 'plano-1', HOJE).tipo).toBe('nao-iniciado');
    expect(situacaoDoAluno(relatorios({ inicio: '2026-01-05' }), 'plano-1', HOJE).tipo).toBe('encerrado');
  });

  it('sugere o mesmo bloco e semana só quando ainda fazem sentido', () => {
    const situacao = situacaoDoAluno(relatorios(), 'plano-1', HOJE);
    const [a, b, c] = rascunho().blocos;
    const semA = { nome: 'Ciclo', blocos: [b, c] };
    expect(posicaoEscolhida(posicaoSugerida(situacao, publicado, semA), semA)).toEqual({ bloco: 0, semana: 2 });
    expect(posicaoSugerida(situacao, publicado, { nome: 'Ciclo', blocos: [a, c] })).toBeNull();
    expect(posicaoSugerida(situacao, publicado, { nome: 'Ciclo', blocos: [{ ...b, semanas: '1' }] })).toBeNull();
    // O aluno está numa versão com outros blocos: os índices não se correspondem.
    expect(posicaoSugerida(situacaoDoAluno(relatorios({ blocos: [faixa('Z', 1), faixa('B', 5), faixa('C', 9)] }), 'plano-1', HOJE), publicado, semA)).toBeNull();
    expect(posicaoSugerida({ tipo: 'falha' }, publicado, semA)).toBeNull();
    expect(posicaoEscolhida({ chave: b.chave, semana: '5' }, semA)).toBeNull();
    expect(posicaoEscolhida({ chave: b.chave, semana: '' }, semA)).toBeNull();
  });
});

type Api = Pick<PrescricoesApi, 'publicarPlano' | 'atualizarPlano' | 'planosPublicados'>;
const api = () => ({
  planosPublicados: vi.fn(async () => [publicado]), publicarPlano: vi.fn(async () => publicado), atualizarPlano: vi.fn(async () => publicado),
});

function telaDe(r: ReactTestRenderer) {
  const textoDe = (n: { findAll: ReactTestRenderer['root']['findAll'] }) =>
    n.findAll((t) => (t.type as unknown) === 'Text').map((t) => [t.props.children].flat().join('')).join('');
  const achar = (rotulo: string) => r.root.findAll((n) => (n.type as unknown) === 'Pressable')
    .find((n) => n.props.accessibilityLabel === rotulo || textoDe(n) === rotulo);
  return {
    achar,
    tocar: async (rotulo: string) => { await act(async () => { await achar(rotulo)!.props.onPress(); }); },
    digitar: async (campo: string, valor: string) => {
      await act(async () => { r.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === campo).props.onChangeText(valor); });
    },
    textos: () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')),
  };
}

async function editar(cliente: ReturnType<typeof api>, lidos: () => Promise<RelatoriosCicloDoVinculo>) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<PublicarPlanoPrescrito api={cliente as unknown as Api} vinculoId="v" fichas={[]} relatorios={{ recebidos: vi.fn(lidos) }} />);
  });
  const tela = telaDe(r);
  await tela.tocar('Plano em blocos');
  await tela.tocar('Editar plano · Ciclo');
  return tela;
}
const escolha = (n: number) => `Onde o aluno continua · plano.editor.bloco(${n})`;

describe('publicar versão nova no app do personal', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(HOJE); });
  afterEach(() => { vi.useRealTimers(); });

  it('sem mexer nos blocos, não pergunta nem envia posição', async () => {
    const cliente = api();
    const tela = await editar(cliente, async () => relatorios());
    await tela.digitar('Nome do plano', 'Outro nome');
    expect(tela.textos()).not.toContain('Onde o aluno continua');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano.mock.calls[0]).toEqual(['plano-1', expect.not.objectContaining({ posicaoDoAluno: expect.anything() })]);
  });

  it('removendo um bloco, mostra a posição do aluno, já a sugere e a envia', async () => {
    const cliente = api();
    const tela = await editar(cliente, async () => relatorios());
    await tela.tocar('Remover bloco · plano.editor.bloco(1)');
    expect(tela.textos().join('\n')).toContain('Posição atual do aluno: bloco B, semana 2');
    expect(tela.achar(escolha(1))!.props.accessibilityState.selected).toBe(true);
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenCalledWith('plano-1', expect.objectContaining({ posicaoDoAluno: { bloco: 0, semana: 2 } }));
  });

  it('sem relatório compartilhado, exige a escolha antes de publicar', async () => {
    const cliente = api();
    const tela = await editar(cliente, async () => ({ compartilhando: false, relatorios: [] }));
    await tela.tocar('Remover bloco · plano.editor.bloco(1)');
    expect(tela.textos()).toContain('Posição atual desconhecida: o aluno não compartilha o relatório do ciclo.');
    expect(tela.achar(escolha(1))!.props.accessibilityState.selected).toBe(false);
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).not.toHaveBeenCalled();
    expect(tela.textos()).toContain('Escolha o bloco em que o aluno continua e uma semana que exista nele.');
    await tela.tocar(escolha(2));
    await tela.digitar('Semana no bloco', '3');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenCalledWith('plano-1', expect.objectContaining({ posicaoDoAluno: { bloco: 1, semana: 3 } }));
  });

  it('falha ao consultar o relatório não impede a escolha', async () => {
    const tela = await editar(api(), async () => { throw new Error('rede'); });
    await tela.tocar('Remover bloco · plano.editor.bloco(1)');
    expect(tela.textos()).toContain('Posição atual desconhecida: não foi possível consultar o relatório do ciclo.');
    expect(tela.achar(escolha(1))).toBeDefined();
  });

  it('quando o servidor exige a posição, abre a escolha, exige e reenvia', async () => {
    const cliente = api();
    cliente.atualizarPlano.mockRejectedValueOnce(new PosicaoDoAlunoObrigatoriaError());
    const tela = await editar(cliente, async () => ({ compartilhando: false, relatorios: [] }));
    // Só nomes: a tela não vê mudança nos blocos.
    await tela.digitar('plano.editor.bloco(1) · plano.editor.nomeBloco', 'Adaptação');
    await tela.digitar('plano.editor.bloco(2) · plano.editor.nomeBloco', 'A');
    expect(tela.textos()).not.toContain('Onde o aluno continua');
    await tela.tocar('Publicar nova versão');
    expect(tela.textos().join()).toContain('O servidor pediu a posição do aluno para esta mudança.');
    expect(tela.textos()).toContain('Onde o aluno continua');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenCalledTimes(1);
    await tela.tocar(escolha(2));
    await tela.digitar('Semana no bloco', '3');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenLastCalledWith('plano-1', expect.objectContaining({ posicaoDoAluno: { bloco: 1, semana: 3 } }));
  });

  it('desfazer a mudança nos blocos depois da recusa tira a escolha obrigatória', async () => {
    const cliente = api();
    cliente.atualizarPlano.mockRejectedValueOnce(new PosicaoDoAlunoObrigatoriaError());
    const tela = await editar(cliente, async () => relatorios());
    await tela.digitar('plano.editor.bloco(1) · plano.editor.nomeBloco', 'Adaptação');
    await tela.tocar('Publicar nova versão');
    expect(tela.textos()).toContain('Onde o aluno continua');
    await tela.digitar('plano.editor.bloco(1) · plano.editor.nomeBloco', 'A');
    expect(tela.textos()).not.toContain('Onde o aluno continua');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenLastCalledWith('plano-1', expect.not.objectContaining({ posicaoDoAluno: expect.anything() }));
  });

  it('semana que o relatório não permite saber aparece como desconhecida', async () => {
    const aberto = { ...faixa('A ⇤', 1), semanaFinal: null };
    const tela = await editar(api(), async () => relatorios({ blocos: [aberto] }));
    await tela.tocar('Remover bloco · plano.editor.bloco(2)');
    expect(tela.textos().join('\n')).toContain('bloco A, semana desconhecida');
  });

  it('a API reconhece a recusa pelo código; outro 400 segue genérico', async () => {
    const responder = (code?: string) => new PrescricoesApi('https://api.test', async () => 't',
      vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ code }), { status: 400 })));
    const corpo = { nome: 'C', blocos: [], versaoBase: 1 };
    await expect(responder('POSICAO_DO_ALUNO_OBRIGATORIA').atualizarPlano('p', corpo)).rejects.toBeInstanceOf(PosicaoDoAlunoObrigatoriaError);
    await expect(responder().atualizarPlano('p', corpo)).rejects.not.toBeInstanceOf(PosicaoDoAlunoObrigatoriaError);
  });

  it('a tela de publicar fichas entrega os relatórios ao plano em blocos', async () => {
    const recebidos = vi.fn(async () => relatorios());
    const cliente = {
      ...api(), doVinculo: vi.fn(async () => [] as PrescricaoRecebida[]),
      vinculosPublicaveis: vi.fn(async () => [{ id: 'v', aluno: { id: 'a', nome: 'Rafa' }, emailAluno: 'rafa@example.com' }]),
      catalogo: vi.fn(async () => []),
    };
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<PublicarPrescricao api={cliente as never} relatorios={{ recebidos }} />); });
    const tela = telaDe(r);
    await tela.tocar('Publicar ficha');
    await tela.tocar('Rafa · rafa@example.com');
    await tela.tocar('Plano em blocos');
    await tela.tocar('Editar plano · Ciclo');
    expect(recebidos).toHaveBeenCalledWith('v');
  });
});
