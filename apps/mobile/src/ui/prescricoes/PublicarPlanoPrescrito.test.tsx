import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi, PrescricoesApiError } from '../../infrastructure/prescricoes/PrescricoesApi';

import { blocoNovo, lerPlano, type PlanoEmRascunho, rascunhoDoPlano, totalDeSemanas } from './planoPrescritoModel';
import { prescricaoText } from './prescricaoText';
import { PublicarPlanoPrescrito } from './PublicarPlanoPrescrito';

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

const VINCULO = 'vinculo-1';
const ficha = (id: string, nome: string, over: Partial<PrescricaoRecebida> = {}): PrescricaoRecebida => ({
  id, vinculoId: VINCULO, autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Rafa' }, nome, versao: 1,
  publicadaEm: '2026-12-31T10:00:00.000Z', exercicios: [], ...over,
});
const fichas = [ficha('f-a', 'Treino A'), ficha('f-b', 'Treino B'), ficha('f-velha', 'Treino antigo', { arquivada: true })];
const semana = (dias: Record<string, string> = {}) => (['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const).map((dia) =>
  ({ dia, prescricaoId: dias[dia] ?? null, nome: dias[dia] ? `Ficha ${dias[dia]}` : null }));
const publicado: PlanoPrescritoRecebido = {
  id: 'plano-1', vinculoId: VINCULO, nomePersonal: 'Marina', versao: 2, publicadoEm: '2026-12-31T10:00:00.000Z', nome: 'Ciclo de verão',
  blocos: [
    { nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla', dias: semana({ seg: 'f-a', qui: 'f-b' }) },
    { nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload', dias: semana({ seg: 'f-a' }) },
  ],
};

describe('plano em blocos do personal: rascunho', () => {
  const ids = ['f-a', 'f-b'];
  const rascunho = (over: Partial<PlanoEmRascunho> = {}): PlanoEmRascunho =>
    ({ nome: ' Ciclo ', blocos: [{ ...blocoNovo(1, 'Bloco'), nome: ' Base ', semanas: '4', dias: { seg: 'f-a', qua: null } }], ...over });

  it('monta o que será publicado, com os sete dias de cada bloco e os nomes aparados', () => {
    const lido = lerPlano(rascunho(), ids);
    expect(lido).toEqual({ nome: 'Ciclo', blocos: [{ nome: 'Base', objetivo: 'livre', semanas: 4, regra: 'livre', dias: [
      { dia: 'seg', prescricaoId: 'f-a' }, { dia: 'ter', prescricaoId: null }, { dia: 'qua', prescricaoId: null }, { dia: 'qui', prescricaoId: null },
      { dia: 'sex', prescricaoId: null }, { dia: 'sab', prescricaoId: null }, { dia: 'dom', prescricaoId: null },
    ] }] });
  });

  it('bloco sem duração só vale no fim', () => {
    const a = { ...blocoNovo(1, 'Bloco'), semanas: '' };
    const b = { ...blocoNovo(2, 'Bloco'), semanas: '2' };
    expect(lerPlano({ nome: 'Ciclo', blocos: [b, a] }, ids)).toMatchObject({ blocos: [{ semanas: 2 }, { semanas: null }] });
    expect(lerPlano({ nome: 'Ciclo', blocos: [a, b] }, ids)).toBe('bloco-sem-fim-no-meio');
  });

  it.each([
    ['nome-do-plano', { nome: '  ' }],
    ['nome-do-plano', { nome: 'x'.repeat(121) }],
    ['sem-blocos', { blocos: [] }],
    ['sem-blocos', { blocos: Array.from({ length: 21 }, (_, i) => blocoNovo(i + 1, 'Bloco')) }],
    ['nome-do-bloco', { blocos: [{ ...blocoNovo(1, 'Bloco'), nome: ' ' }] }],
    ['duracao', { blocos: [{ ...blocoNovo(1, 'Bloco'), semanas: '0' }] }],
    ['duracao', { blocos: [{ ...blocoNovo(1, 'Bloco'), semanas: '53' }] }],
    ['duracao', { blocos: [{ ...blocoNovo(1, 'Bloco'), semanas: '2,5' }] }],
    ['ficha-indisponivel', { blocos: [{ ...blocoNovo(1, 'Bloco'), dias: { seg: 'f-velha' } }] }],
  ] as const)('aponta %s', (erro, over) => {
    expect(lerPlano(rascunho(over as Partial<PlanoEmRascunho>), ids)).toBe(erro);
  });

  it('abrir um plano publicado e publicar sem mexer mantém o conteúdo', () => {
    const lido = lerPlano(rascunhoDoPlano(publicado), ids);
    expect(lido).toMatchObject({ nome: 'Ciclo de verão', blocos: [
      { nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }, { nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload' },
    ] });
    expect(typeof lido === 'string' ? [] : lido.blocos[0].dias.filter((d) => d.prescricaoId)).toEqual([
      { dia: 'seg', prescricaoId: 'f-a' }, { dia: 'qui', prescricaoId: 'f-b' },
    ]);
  });

  it('ficha que saiu do ar some do dia ao abrir o plano; valor desconhecido de objetivo ou regra vira livre', () => {
    const comProblema: PlanoPrescritoRecebido = { ...publicado, blocos: [{
      nome: 'Base', objetivo: 'cutting' as never, semanas: null, regra: 'ondulada' as never,
      dias: [{ dia: 'seg', prescricaoId: 'f-velha', nome: 'Treino antigo', indisponivel: true }, { dia: 'ter', prescricaoId: 'f-a', nome: 'Treino A' }],
    }] };
    expect(rascunhoDoPlano(comProblema).blocos[0]).toMatchObject({ objetivo: 'livre', regra: 'livre', semanas: '', dias: { seg: null, ter: 'f-a' } });
  });

  it('soma as semanas; plano com bloco sem fim não tem total', () => {
    expect(totalDeSemanas(publicado.blocos)).toBe(5);
    expect(totalDeSemanas([{ semanas: 4 }, { semanas: null }])).toBeNull();
  });
});

type Api = Pick<PrescricoesApi, 'publicarPlano' | 'atualizarPlano' | 'planosPublicados'>;
function api(over: Partial<Record<keyof Api, ReturnType<typeof vi.fn>>> = {}) {
  return {
    planosPublicados: vi.fn(async () => [] as PlanoPrescritoRecebido[]),
    publicarPlano: vi.fn(async () => publicado),
    atualizarPlano: vi.fn(async () => publicado),
    ...over,
  };
}

async function montar(cliente = api(), lista = fichas) {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<PublicarPlanoPrescrito api={cliente as unknown as Api} vinculoId={VINCULO} fichas={lista} />); });
  const rotulos = () => r.root.findAll((n) => (n.type as unknown) === 'Pressable').map((n) =>
    (n.props.accessibilityLabel as string | undefined) ?? n.findAll((t) => (t.type as unknown) === 'Text').map((t) => [t.props.children].flat().join('')).join(''));
  const botao = (rotulo: string) => {
    const achado = r.root.findAll((n) => (n.type as unknown) === 'Pressable').find((n) => n.props.accessibilityLabel === rotulo
      || n.findAll((t) => (t.type as unknown) === 'Text' && [t.props.children].flat().join('') === rotulo).length > 0);
    if (!achado) throw new Error(`Sem botão "${rotulo}". Há: ${rotulos().join(' | ')}`);
    return achado;
  };
  return {
    r, rotulos, botao,
    tocar: async (rotulo: string) => { await act(async () => { await botao(rotulo).props.onPress(); }); },
    digitar: async (campo: string, valor: string) => {
      await act(async () => { r.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === campo).props.onChangeText(valor); });
    },
    textos: () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')),
  };
}

afterEach(() => { vi.clearAllMocks(); });

describe('PublicarPlanoPrescrito', () => {
  it('fechado, não consulta nada; aberto, consulta os planos do vínculo', async () => {
    const cliente = api();
    const tela = await montar(cliente);
    expect(cliente.planosPublicados).not.toHaveBeenCalled();
    await tela.tocar('Plano em blocos');
    expect(cliente.planosPublicados).toHaveBeenCalledWith(VINCULO);
    expect(tela.textos()).toContain('Nenhum plano em blocos publicado para este aluno.');
    await tela.tocar('Fechar');
    expect(tela.rotulos()).toEqual(['Plano em blocos']);
  });

  it('sem ficha disponível não deixa montar o plano', async () => {
    const tela = await montar(api(), [fichas[2]]);
    await tela.tocar('Plano em blocos');
    expect(tela.textos()).toContain('Publique pelo menos uma ficha para este aluno antes de montar o plano.');
    expect(tela.rotulos()).not.toContain('Montar plano em blocos');
  });

  it('falha ao consultar mostra erro com nova tentativa', async () => {
    const cliente = api({ planosPublicados: vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue([publicado]) });
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Tentar novamente');
    expect(tela.textos()).toContain('Ciclo de verão');
  });

  it('monta um plano de dois blocos, escolhe as fichas dos dias e publica', async () => {
    const cliente = api();
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Montar plano em blocos');

    await tela.digitar('Nome do plano', 'Ciclo de verão');
    await tela.digitar('plano.editor.bloco(1) · plano.editor.nomeBloco', 'Acumulação');
    await tela.tocar('plano.editor.bloco(1) · plano.editor.objetivoLabel · plano.editor.objetivo.hipertrofia');
    await tela.tocar('plano.editor.bloco(1) · plano.editor.regraLabel · plano.editor.regra.dupla');
    await tela.tocar('plano.editor.bloco(1) · treinos.plano.dia.seg · Descanso');
    // Só as fichas disponíveis aparecem para escolher.
    expect(tela.rotulos()).toEqual(['Descanso', 'Treino A', 'Treino B', 'Voltar']);
    await tela.tocar('Treino A');
    expect(tela.rotulos()).toContain('plano.editor.bloco(1) · treinos.plano.dia.seg · Treino A');

    await tela.tocar('plano.editor.adicionarBloco');
    await tela.digitar('plano.editor.bloco(2) · plano.editor.nomeBloco', 'Deload');
    await tela.digitar('plano.editor.bloco(2) · Duração em semanas (vazio = sem fim)', '1');
    await tela.tocar('plano.editor.bloco(2) · treinos.plano.dia.qui · Descanso');
    await tela.tocar('Treino B');

    await tela.tocar('Publicar plano');
    expect(cliente.publicarPlano).toHaveBeenCalledTimes(1);
    const enviado = cliente.publicarPlano.mock.calls[0][0] as { id: string; vinculoId: string; nome: string; blocos: { nome: string; semanas: number; objetivo: string; regra: string; dias: { dia: string; prescricaoId: string | null }[] }[] };
    expect(enviado).toMatchObject({ vinculoId: VINCULO, nome: 'Ciclo de verão', blocos: [
      { nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }, { nome: 'Deload', objetivo: 'livre', semanas: 1, regra: 'livre' },
    ] });
    expect(enviado.id).toBeTruthy();
    expect(enviado.blocos.map((b) => b.dias.filter((d) => d.prescricaoId))).toEqual([[{ dia: 'seg', prescricaoId: 'f-a' }], [{ dia: 'qui', prescricaoId: 'f-b' }]]);
    // Volta à lista, avisa e consulta de novo.
    expect(tela.textos()).toContain('Plano publicado para o aluno.');
    expect(cliente.planosPublicados).toHaveBeenCalledTimes(2);
  });

  it('rascunho inválido mostra o problema e não envia', async () => {
    const cliente = api();
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Montar plano em blocos');
    expect(tela.textos()).not.toContain('Dê um nome ao plano (até 120 caracteres).');
    await tela.tocar('Publicar plano');
    expect(tela.textos()).toContain('Dê um nome ao plano (até 120 caracteres).');
    expect(cliente.publicarPlano).not.toHaveBeenCalled();
  });

  it('nova tentativa depois de uma falha usa o mesmo id; mudar o conteúdo gera outro', async () => {
    const cliente = api({ publicarPlano: vi.fn().mockRejectedValueOnce(new Error('rede')).mockRejectedValueOnce(new Error('rede')).mockResolvedValue(publicado) });
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Montar plano em blocos');
    await tela.digitar('Nome do plano', 'Ciclo');
    await tela.tocar('Publicar plano');
    expect(tela.textos()).toContain('Não foi possível publicar o plano. Tente novamente.');
    await tela.tocar('Publicar plano');
    await tela.digitar('Nome do plano', 'Ciclo B');
    await tela.tocar('Publicar plano');
    const ids = cliente.publicarPlano.mock.calls.map(([dados]) => (dados as { id: string }).id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('edita um plano publicado, remove um bloco e publica a versão seguinte', async () => {
    const cliente = api({ planosPublicados: vi.fn(async () => [publicado]) });
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    expect(tela.textos()).toEqual(expect.arrayContaining([
      'Versão 2 · plano.editor.semanas(5)',
      'Acumulação · plano.editor.objetivo.hipertrofia · plano.editor.semanas(4) · plano.editor.regra.dupla',
      'treinos.plano.dia.seg · Ficha f-a',
    ]));
    await tela.tocar('Editar plano · Ciclo de verão');
    expect(tela.rotulos()).toContain('plano.editor.bloco(1) · treinos.plano.dia.qui · Treino B');
    await tela.tocar('Remover bloco · plano.editor.bloco(2)');
    await tela.tocar('Publicar nova versão');
    expect(cliente.atualizarPlano).toHaveBeenCalledWith('plano-1', expect.objectContaining({ versaoBase: 2, nome: 'Ciclo de verão' }));
    expect((cliente.atualizarPlano.mock.calls[0][1] as { blocos: unknown[] }).blocos).toHaveLength(1);
    expect(cliente.publicarPlano).not.toHaveBeenCalled();
  });

  it('plano alterado em outro aparelho avisa em vez de publicar por cima', async () => {
    const cliente = api({
      planosPublicados: vi.fn(async () => [publicado]),
      atualizarPlano: vi.fn().mockRejectedValue(new PrescricoesApiError(409)),
    });
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Editar plano · Ciclo de verão');
    await tela.tocar('Publicar nova versão');
    expect(tela.textos()).toContain('O plano foi alterado em outro aparelho. Feche e abra de novo antes de publicar.');
    await tela.tocar('Cancelar');
    expect(tela.rotulos()).toContain('Montar plano em blocos');
  });

  it('vínculo em modo de consulta explica por que não publica', async () => {
    const cliente = api({ publicarPlano: vi.fn().mockRejectedValue(new PrescricoesApiError(403, 'VINCULO_EM_CONSULTA')) });
    const tela = await montar(cliente);
    await tela.tocar('Plano em blocos');
    await tela.tocar('Montar plano em blocos');
    await tela.digitar('Nome do plano', 'Ciclo');
    await tela.tocar('Publicar plano');
    expect(tela.textos()).toContain(prescricaoText['pt-BR'].erroVinculoEmConsulta);
  });

  it('plano publicado com ficha que saiu do ar mostra o aviso no resumo', async () => {
    const comAviso: PlanoPrescritoRecebido = { ...publicado, blocos: [{ ...publicado.blocos[0], semanas: null,
      dias: [{ dia: 'seg', prescricaoId: 'f-velha', nome: 'Treino antigo', indisponivel: true }] }] };
    const tela = await montar(api({ planosPublicados: vi.fn(async () => [comAviso]) }));
    await tela.tocar('Plano em blocos');
    expect(tela.textos()).toEqual(expect.arrayContaining([
      'Versão 2', 'treinos.plano.dia.seg · Treino antigo · ficha indisponível',
      'Acumulação · plano.editor.objetivo.hipertrofia · plano.editor.semFim · plano.editor.regra.dupla',
    ]));
  });
});

describe('PrescricoesApi: plano em blocos', () => {
  it('fala com as rotas do plano prescrito', async () => {
    const pedidos: { url: string; method: string; body: unknown }[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      pedidos.push({ url: String(url), method: options?.method ?? 'GET', body: options?.body ? JSON.parse(options.body as string) as unknown : undefined });
      return new Response(JSON.stringify(String(url).includes('publicados') || String(url).includes('recebidos') ? [publicado] : publicado),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const cliente = new PrescricoesApi('https://api.test/api/v1', async () => 'token', fetchFn);
    const conteudo = { nome: 'Ciclo', blocos: [] };
    await expect(cliente.publicarPlano({ id: 'p', vinculoId: VINCULO, ...conteudo })).resolves.toEqual(publicado);
    await cliente.atualizarPlano('plano 1', { ...conteudo, versaoBase: 2 });
    await expect(cliente.planosPublicados('v 1')).resolves.toEqual([publicado]);
    await cliente.planosRecebidos();
    expect(pedidos.map(({ url, method }) => [method, url.replace('https://api.test/api/v1', '')])).toEqual([
      ['POST', '/prescricoes/planos'], ['POST', '/prescricoes/planos/plano%201/versoes'],
      ['GET', '/prescricoes/planos/publicados?vinculoId=v%201'], ['GET', '/prescricoes/planos/recebidos'],
    ]);
    expect(pedidos[1].body).toEqual({ ...conteudo, versaoBase: 2 });
  });
});
