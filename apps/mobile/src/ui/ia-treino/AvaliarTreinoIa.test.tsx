import type { AvaliacaoTreinoIaConcluida, PrescricaoRecebida, PropostaAlteracaoIa, VinculoPublicavel } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacaoTreinoIaApi } from '../../infrastructure/ia-treino/AvaliacaoTreinoIaApi';
import { GeracaoTreinoIaApi } from '../../infrastructure/ia-treino/GeracaoTreinoIaApi';
import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { prescricaoText } from '../prescricoes/prescricaoText';
import { PublicarPrescricao } from '../prescricoes/PublicarPrescricao';

import { avaliacaoIaText, type MotivoErroAvaliacaoIa, type MotivoErroDecisaoIa } from './avaliacaoIaText';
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
const supino = { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' as const };
const remada = { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' as const };
const prancha = { id: 'prancha', nome: 'Prancha', tipo: 'hold' as const };
const ficha = (versao = 1): PrescricaoRecebida => ({
  id: 'ficha-a', vinculoId: vinculo.id, autor: { id: 'p', nome: 'Personal' }, aluno: vinculo.aluno, nome: 'Treino A', versao,
  publicadaEm: '2026-12-20T12:00:00.000Z', exercicios: [{ ...supino, recomendacao: { series: 3, repeticoes: 10 } }, { ...prancha, recomendacao: { series: 3, duracaoSegundos: 30 } }],
});
const proposta = (numero: number, extra: Partial<PropostaAlteracaoIa>): PropostaAlteracaoIa => ({
  numero, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'ajustar', justificativa: 'Carga estagnada.', estado: 'pendente', ...extra,
});
const ajuste = proposta(1, { exercicio: supino, recomendacao: { series: 4, repeticoes: 8, cargaKg: 45, descansoSegundos: 90 } });
const adicao = proposta(2, { tipo: 'adicionar', novoExercicio: remada, recomendacao: { series: 3, repeticoes: 12 }, justificativa: 'Falta volume de costas.' });

function avaliacao(extra: Partial<AvaliacaoTreinoIaConcluida> = {}): AvaliacaoTreinoIaConcluida {
  return {
    id: 'avaliacao-1', vinculoId: vinculo.id, estado: 'relatorio', concluidaEm: '2026-12-20T12:00:00.000Z',
    pontosFortes: ['Boa frequência semanal.'],
    problemas: [
      { categoria: 'volume', descricao: 'Pouco volume de costas.' }, { categoria: 'progressao', descricao: 'Supino sem progressão.' },
      { categoria: 'aderencia', descricao: 'Duas sessões perdidas.' }, { categoria: 'outro', descricao: 'Aquecimento curto.' },
    ],
    propostas: [ajuste, adicao], ...extra,
  };
}
const decidida = (numero: number, estado: 'aprovada' | 'rejeitada', origem = avaliacao()) => ({
  ...origem, propostas: origem.propostas.map((item) => item.numero === numero ? { ...item, estado, decididaEm: '2026-12-20T12:10:00.000Z' } : item),
});

type Resposta = object | (() => Response | Promise<Response>);
interface Chamada { rota: string; corpo: Record<string, unknown> }

/** Servidor falso sobre `fetch`: os clientes HTTP reais do app rodam contra ele. */
function servidor(avaliacoes: Resposta[], { recentes = [] as AvaliacaoTreinoIaConcluida[], decisoes = [] as Resposta[] } = {}) {
  const chamadas: Chamada[] = [];
  const responder = (fila: Resposta[], oQue: string) => {
    const proxima = fila.shift();
    if (!proxima) throw new Error(`${oQue} inesperada`);
    return typeof proxima === 'function' ? proxima() : Response.json(proxima);
  };
  const fetchFn = vi.fn<typeof fetch>(async (url, opcoes) => {
    const { pathname } = new URL(String(url));
    const rota = `${opcoes?.method ?? 'GET'} ${pathname.replace('/api/v1', '')}`;
    const corpo = opcoes?.body ? JSON.parse(String(opcoes.body)) as Record<string, unknown> : {};
    chamadas.push({ rota, corpo });
    if (rota === 'GET /prescricoes/vinculos-publicaveis') return Response.json([vinculo]);
    // A versão da ficha sobe a cada consulta: dá para ver na tela que a lista recarregou.
    if (rota === `GET /prescricoes/vinculos/${vinculo.id}`) return Response.json([ficha(chamadas.filter((chamada) => chamada.rota === rota).length)]);
    if (rota === 'GET /ia/treinos/geracoes') return Response.json([]);
    if (rota === 'GET /ia/treinos/avaliacoes') return Response.json(recentes);
    if (rota === 'POST /ia/treinos/avaliacoes') return responder(avaliacoes, 'avaliação');
    if (/^POST \/ia\/treinos\/avaliacoes\/.+\/decisao$/.test(rota)) return responder(decisoes, 'decisão');
    throw new Error(`Rota inesperada: ${rota}`);
  });
  const token = async () => 'token';
  return {
    chamadas,
    rotas: () => chamadas.map(({ rota }) => rota),
    das: (rota: string) => chamadas.filter((chamada) => chamada.rota === rota).map(({ corpo }) => corpo),
    api: new PrescricoesApi(base, token, fetchFn),
    geracao: new GeracaoTreinoIaApi(base, token, fetchFn),
    ia: new AvaliacaoTreinoIaApi(base, token, fetchFn),
  };
}
const recusa = (status: number, code?: string) => () => Response.json({ statusCode: status, ...(code ? { code } : {}), message: 'x' }, { status });
const ROTA = 'POST /ia/treinos/avaliacoes';
const decisao = (numero: number, id = 'avaliacao-1') => `POST /ia/treinos/avaliacoes/${id}/propostas/${numero}/decisao`;
const fichasDoVinculo = `GET /prescricoes/vinculos/${vinculo.id}`;

let ui: ReactTestRenderer;
afterEach(async () => {
  await act(async () => { ui?.unmount(); });
  idioma.atual = 'pt-BR';
});

const textos = () => ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
const alertas = () => ui.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert').map(({ props }) => [props.children].flat().join(''));
const botoes = () => ui.root.findAll((node) => String(node.type) === 'Pressable');
const rotulo = (node: ReactTestInstance) => node.findAll((child) => String(child.type) === 'Text').map(({ props }) => [props.children].flat().join('')).join('');
const botao = (nome: string) => botoes().find((node) => rotulo(node) === nome);
const campo = (nome: string) => ui.root.findAll((node) => String(node.type) === 'TextInput').find(({ props }) => props.accessibilityLabel === nome);
async function tocar(nome: string) {
  expect(botao(nome), `botão "${nome}" entre: ${botoes().map(rotulo).join(' | ')}`).toBeDefined();
  await act(async () => { await botao(nome)!.props.onPress(); });
}
async function digitar(nome: string, valor: string) {
  expect(campo(nome), `campo "${nome}"`).toBeDefined();
  await act(async () => { campo(nome)!.props.onChangeText(valor); });
}

/** Abre a publicação, escolhe o aluno e abre a avaliação com IA. */
async function abrir(mundo: ReturnType<typeof servidor>, locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  idioma.atual = locale;
  await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={mundo.api} ia={mundo.geracao} avaliacaoIa={mundo.ia} />); });
  await tocar(prescricaoText[locale].publicar);
  await tocar('Ana · ana@example.test');
  await tocar(avaliacaoIaText[locale].abrir);
  return { t: avaliacaoIaText[locale], p: prescricaoText[locale], g: geracaoIaText[locale] };
}
/** Já com o relatório padrão na tela. */
async function comRelatorio(decisoes: Resposta[], relatorio = avaliacao(), locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  const mundo = servidor([relatorio], { decisoes });
  const { t } = await abrir(mundo, locale);
  await tocar(t.avaliar);
  return { mundo, t };
}

describe('avaliar treino com IA', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s: pede, responde às perguntas da IA e lê o relatório em três partes, sem alterar ficha', async (locale) => {
    const mundo = servidor([{ id: 'x', estado: 'perguntas', perguntas: ['Qual o objetivo do aluno?'] }, avaliacao()]);
    const { t, p, g } = await abrir(mundo, locale);
    expect(textos()).toEqual(expect.arrayContaining([t.aviso, t.custo, t.dados]));
    // Com a avaliação aberta, o editor em branco e a geração com IA saem da tela: fica um fluxo só.
    expect(campo(p.nomeFicha)).toBeUndefined();
    expect(botao(g.abrir)).toBeUndefined();

    await digitar(t.orientacoes, ' Olhe o volume de costas ');
    await tocar(t.avaliar);

    expect(textos()).toEqual(expect.arrayContaining([t.perguntasTitulo, t.perguntasAviso]));
    expect(botao(t.enviarRespostas)!.props.disabled).toBe(true);
    await digitar('Qual o objetivo do aluno?', ' Hipertrofia ');
    await tocar(t.enviarRespostas);

    const [primeiro, segundo] = mundo.das(ROTA);
    expect(primeiro).toEqual({ id: expect.any(String), vinculoId: vinculo.id, orientacoes: 'Olhe o volume de costas' });
    expect(segundo).toEqual({ ...primeiro, id: expect.any(String), respostas: [{ pergunta: 'Qual o objetivo do aluno?', resposta: 'Hipertrofia' }] });
    // Responder às perguntas é OUTRO pedido: a chave de idempotência muda.
    expect(segundo.id).not.toBe(primeiro.id);

    const tela = textos();
    const posicao = (texto: string) => tela.indexOf(texto);
    expect(tela).toEqual(expect.arrayContaining([t.relatorioTitulo, t.relatorioAviso, t.creditoUsado]));
    // As três partes, nesta ordem, cada uma com o seu conteúdo.
    expect(posicao(t.pontosFortes)).toBeGreaterThan(-1);
    expect(posicao('Boa frequência semanal.')).toBeGreaterThan(posicao(t.pontosFortes));
    expect(posicao(t.problemas)).toBeGreaterThan(posicao('Boa frequência semanal.'));
    for (const linha of [
      `${t.categorias.volume} · Pouco volume de costas.`, `${t.categorias.progressao} · Supino sem progressão.`,
      `${t.categorias.aderencia} · Duas sessões perdidas.`, `${t.categorias.outro} · Aquecimento curto.`,
    ]) expect(posicao(linha)).toBeGreaterThan(posicao(t.problemas));
    expect(posicao(t.propostas)).toBeGreaterThan(posicao(`${t.categorias.outro} · Aquecimento curto.`));
    expect(tela).toEqual(expect.arrayContaining([
      t.proposta(1, 'Treino A'), `${t.ajustar('Supino reto')} · 4 × 8 · 45 kg · ${t.descanso(90)}`, `${t.justificativa} · Carga estagnada.`,
      t.proposta(2, 'Treino A'), `${t.adicionar('Remada curvada')} · 3 × 12`, `${t.justificativa} · Falta volume de costas.`,
    ]));
    // O relatório chegou e nenhuma decisão foi enviada: nada muda sem a ação do personal.
    expect(mundo.rotas().filter((rota) => rota.endsWith('/decisao'))).toEqual([]);
    expect(mundo.rotas().filter((rota) => rota.startsWith('POST /prescricoes'))).toEqual([]);
  });

  it('pedido sem orientações manda só o id e o vínculo', async () => {
    const { mundo } = await comRelatorio([]);
    expect(mundo.das(ROTA)).toEqual([{ id: expect.any(String), vinculoId: vinculo.id }]);
  });

  it('descreve cada tipo de proposta: substituir, remover e exercício por tempo', async () => {
    const { t } = await comRelatorio([], avaliacao({ propostas: [
      proposta(1, { tipo: 'substituir', exercicio: supino, novoExercicio: remada }),
      proposta(2, { tipo: 'remover', exercicio: prancha }),
      proposta(3, { tipo: 'ajustar', exercicio: prancha, recomendacao: { series: 3, duracaoSegundos: 45 } }),
    ] }));
    expect(textos()).toEqual(expect.arrayContaining([
      t.substituir('Supino reto', 'Remada curvada'), t.remover('Prancha'), `${t.ajustar('Prancha')} · 3 × 45 s`,
    ]));
  });

  it('relatório sem pontos fortes, sem problemas e sem propostas diz isso em cada parte', async () => {
    const { t } = await comRelatorio([], avaliacao({ pontosFortes: [], problemas: [], propostas: [] }));
    expect(textos()).toEqual(expect.arrayContaining([t.semPontosFortes, t.semProblemas, t.semPropostas]));
  });

  describe('decisão de cada proposta', () => {
    it.each(['pt-BR', 'en-US'] as const)('em %s: aprovar UMA proposta envia só a decisão dela, marca só ela e recarrega as fichas', async (locale) => {
      const { mundo, t } = await comRelatorio([decidida(1, 'aprovada')], avaliacao(), locale);
      const consultasAntes = mundo.das(fichasDoVinculo).length;

      await tocar(t.aprovar(1));

      expect(mundo.rotas().filter((rota) => rota.endsWith('/decisao'))).toEqual([decisao(1)]);
      expect(mundo.das(decisao(1))).toEqual([{ decisao: 'aprovar' }]);
      expect(textos()).toContain(t.aprovada);
      expect(textos()).not.toContain(t.rejeitada);
      expect(botao(t.aprovar(1))).toBeUndefined();
      // A outra proposta segue pendente, à espera da decisão própria.
      expect(botao(t.aprovar(2))).toBeDefined();
      expect(botao(t.rejeitar(2))).toBeDefined();
      // A lista de fichas do aluno é consultada de novo, para mostrar a versão que o personal publicou.
      expect(mundo.das(fichasDoVinculo)).toHaveLength(consultasAntes + 1);
      // O app não publica nada por conta própria: a alteração é feita pelo servidor, na decisão.
      expect(mundo.rotas().filter((rota) => rota.startsWith('POST /prescricoes'))).toEqual([]);
    });

    it('rejeitar registra a decisão e NÃO recarrega as fichas, que não mudaram', async () => {
      const { mundo, t } = await comRelatorio([decidida(2, 'rejeitada')]);
      const consultasAntes = mundo.das(fichasDoVinculo).length;

      await tocar(t.rejeitar(2));

      expect(mundo.das(decisao(2))).toEqual([{ decisao: 'rejeitar' }]);
      expect(textos()).toContain(t.rejeitada);
      expect(botao(t.rejeitar(2))).toBeUndefined();
      expect(botao(t.aprovar(1))).toBeDefined();
      expect(mundo.das(fichasDoVinculo)).toHaveLength(consultasAntes);
    });

    it('decide as duas propostas, uma de cada vez', async () => {
      const umaAprovada = decidida(1, 'aprovada');
      const { mundo, t } = await comRelatorio([umaAprovada, decidida(2, 'rejeitada', umaAprovada)]);
      await tocar(t.aprovar(1));
      await tocar(t.rejeitar(2));
      expect(mundo.rotas().filter((rota) => rota.endsWith('/decisao'))).toEqual([decisao(1), decisao(2)]);
      expect(textos()).toEqual(expect.arrayContaining([t.aprovada, t.rejeitada]));
    });

    it('enquanto uma decisão está a caminho, as outras ficam bloqueadas e um segundo toque não envia de novo', async () => {
      let liberar!: (resposta: Response) => void;
      const { mundo, t } = await comRelatorio([() => new Promise<Response>((resolver) => { liberar = resolver; })]);

      await act(async () => { void botao(t.aprovar(1))!.props.onPress(); });
      expect(textos()).toContain(t.decidindo);
      expect([t.aprovar(1), t.rejeitar(1), t.aprovar(2), t.rejeitar(2)].map((nome) => botao(nome)!.props.disabled)).toEqual([true, true, true, true]);
      await act(async () => { void botao(t.aprovar(1))!.props.onPress(); });
      await act(async () => { liberar(Response.json(decidida(1, 'aprovada'))); });

      expect(mundo.rotas().filter((rota) => rota.endsWith('/decisao'))).toHaveLength(1);
      expect(textos()).not.toContain(t.decidindo);
      expect(botao(t.aprovar(2))!.props.disabled).toBe(false);
    });

    const recusasDaDecisao: Array<[string, () => Response, MotivoErroDecisaoIa]> = [
      ['a ficha mudou depois da avaliação', recusa(409, 'FICHA_ALTERADA_DESDE_A_AVALIACAO'), 'fichaAlterada'],
      ['a proposta já tinha outra decisão e a avaliação não pôde ser relida', recusa(409, 'PROPOSTA_IA_JA_DECIDIDA'), 'jaDecididaSemAtualizar'],
      ['o exercício proposto saiu do catálogo', recusa(409, 'PROPOSTA_IA_NAO_APLICAVEL'), 'naoAplicavel'],
      ['o vínculo está em consulta', recusa(403, 'VINCULO_EM_CONSULTA'), 'emConsulta'],
      ['a assinatura está em consulta', recusa(403, 'ASSINATURA_EM_CONSULTA'), 'emConsulta'],
      ['a avaliação ou o vínculo não existe mais', recusa(404), 'naoEncontrada'],
      ['a decisão foi recusada pelas regras', recusa(400), 'pedidoInvalido'],
      ['o servidor falhou', recusa(500), 'erro'],
      ['o código é desconhecido', recusa(409, 'CODIGO_NOVO'), 'erro'],
      ['a rede caiu', () => { throw new TypeError('rede'); }, 'erro'],
    ];
    it.each(recusasDaDecisao)('quando %s, explica com o texto próprio, só naquela proposta, e nada é marcado nem recarregado', async (_, resposta, motivo) => {
      const { mundo, t } = await comRelatorio([resposta]);
      const consultasAntes = mundo.das(fichasDoVinculo).length;

      await tocar(t.aprovar(1));

      expect(alertas()).toEqual([t.errosDecisao[motivo]]);
      expect(textos()).not.toContain(t.aprovada);
      expect(mundo.das(fichasDoVinculo)).toHaveLength(consultasAntes);
      // A proposta segue na tela, e a outra continua decidível.
      expect(botao(t.rejeitar(1))!.props.disabled).toBe(false);
      expect(botao(t.aprovar(2))!.props.disabled).toBe(false);
    });

    it('cada recusa da decisão tem um texto diferente, nos dois idiomas', () => {
      for (const locale of ['pt-BR', 'en-US'] as const) {
        const mensagens = Object.values(avaliacaoIaText[locale].errosDecisao);
        expect(new Set(mensagens).size).toBe(mensagens.length);
      }
    });

    it.each([
      ['rejeitada', 'aprovar', 'rejeitada'],
      ['aprovada', 'rejeitar', 'aprovada'],
    ] as const)('proposta já %s em outro aparelho: ao tentar %s, relê a avaliação e mostra o estado real, sem os botões', async (estado, tentativa, textoDoEstado) => {
      const recentes: AvaliacaoTreinoIaConcluida[] = [];
      const mundo = servidor([avaliacao()], { recentes, decisoes: [recusa(409, 'PROPOSTA_IA_JA_DECIDIDA')] });
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      // Enquanto esta tela estava aberta, a proposta 1 foi decidida por fora.
      recentes.push(decidida(1, estado));
      const consultasAntes = mundo.das(fichasDoVinculo).length;

      await tocar(tentativa === 'aprovar' ? t.aprovar(1) : t.rejeitar(1));

      expect(mundo.rotas().filter((rota) => rota === 'GET /ia/treinos/avaliacoes')).toHaveLength(2);
      expect(alertas()).toEqual([t.errosDecisao.jaDecidida]);
      expect(textos()).toContain(t[textoDoEstado]);
      expect(botao(t.aprovar(1))).toBeUndefined();
      expect(botao(t.rejeitar(1))).toBeUndefined();
      // A outra proposta segue pendente e decidível.
      expect(botao(t.aprovar(2))!.props.disabled).toBe(false);
      // A decisão de fora pode ter publicado uma versão: a lista de fichas é relida.
      expect(mundo.das(fichasDoVinculo)).toHaveLength(consultasAntes + 1);
    });

    it('proposta já decidida por fora, mas a releitura falha ou não traz esta avaliação: avisa para reabrir e mantém a tela', async () => {
      for (const releitura of [async () => { throw new Error('fora'); }, async () => [avaliacao({ id: 'outra-avaliacao' })]]) {
        const mundo = servidor([avaliacao()], { decisoes: [recusa(409, 'PROPOSTA_IA_JA_DECIDIDA')] });
        const { t } = await abrir(mundo);
        await tocar(t.avaliar);
        vi.spyOn(mundo.ia, 'recentes').mockImplementation(releitura);

        await tocar(t.aprovar(1));

        expect(alertas()).toEqual([t.errosDecisao.jaDecididaSemAtualizar]);
        expect(botao(t.rejeitar(1))!.props.disabled).toBe(false);
        await act(async () => { ui.unmount(); });
      }
    });

    it('depois de uma recusa, a proposta ainda pode ser rejeitada e o aviso some', async () => {
      const { t } = await comRelatorio([recusa(409, 'FICHA_ALTERADA_DESDE_A_AVALIACAO'), decidida(1, 'rejeitada')]);
      await tocar(t.aprovar(1));
      await tocar(t.rejeitar(1));
      expect(alertas()).toEqual([]);
      expect(textos()).toContain(t.rejeitada);
    });
  });

  describe('recusas do pedido', () => {
    const recusas: Array<[string, () => Response, MotivoErroAvaliacaoIa]> = [
      ['sem assinatura vigente', recusa(403, 'COTA_IA_SEM_ASSINATURA_VIGENTE'), 'semAssinatura'],
      ['sem crédito', recusa(403, 'COTA_IA_SEM_CREDITO'), 'semCredito'],
      ['avaliação em andamento', recusa(409, 'AVALIACAO_IA_EM_ANDAMENTO'), 'emAndamento'],
      ['IA indisponível', recusa(503, 'IA_INDISPONIVEL'), 'indisponivel'],
      ['vínculo em consulta', recusa(403, 'VINCULO_EM_CONSULTA'), 'emConsulta'],
      ['assinatura em consulta', recusa(403, 'ASSINATURA_EM_CONSULTA'), 'emConsulta'],
      ['id reutilizado', recusa(409, 'AVALIACAO_IA_ID_REUTILIZADO'), 'idReutilizado'],
      ['aluno sem ficha publicada', recusa(409, 'AVALIACAO_IA_SEM_FICHA'), 'semFicha'],
      ['vínculo encerrado', recusa(404), 'vinculoEncerrado'],
      ['pedido fora das regras', recusa(400), 'pedidoInvalido'],
      ['falha sem código', recusa(500), 'erro'],
      ['código desconhecido', recusa(409, 'CODIGO_NOVO'), 'erro'],
      ['rede fora', () => { throw new TypeError('rede'); }, 'erro'],
    ];
    it.each(recusas)('%s: explica com o texto próprio e oferece tentar de novo', async (_, resposta, motivo) => {
      const mundo = servidor([resposta]);
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      expect(alertas()).toEqual([t.erros[motivo]]);
      expect(botao(t.tentar)).toBeDefined();
      expect(textos()).not.toContain(t.relatorioTitulo);
    });

    it('cada recusa do pedido tem um texto diferente, nos dois idiomas', () => {
      for (const locale of ['pt-BR', 'en-US'] as const) {
        const mensagens = Object.values(avaliacaoIaText[locale].erros);
        expect(new Set(mensagens).size).toBe(mensagens.length);
      }
    });

    it.each([
      ['falha da IA', recusa(503, 'IA_INDISPONIVEL')],
      ['avaliação em andamento', recusa(409, 'AVALIACAO_IA_EM_ANDAMENTO')],
      ['rede fora', () => { throw new TypeError('rede'); }],
    ])('tentar de novo depois de %s repete o MESMO id: o pedido nunca consome dois créditos', async (_, resposta) => {
      const mundo = servidor([resposta, avaliacao()]);
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      await tocar(t.tentar);
      const [primeiro, segundo] = mundo.das(ROTA);
      expect(segundo.id).toBe(primeiro.id);
      expect(textos()).toContain(t.relatorioTitulo);
    });

    it.each([
      ['id reutilizado', recusa(409, 'AVALIACAO_IA_ID_REUTILIZADO')],
      ['pedido fora das regras', recusa(400)],
    ])('depois de %s a nova tentativa usa um id NOVO, que o servidor pode aceitar', async (_, resposta) => {
      const mundo = servidor([resposta, avaliacao()]);
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      await tocar(t.tentar);
      const [primeiro, segundo] = mundo.das(ROTA);
      expect(segundo.id).not.toBe(primeiro.id);
    });

    it('mudar o pedido depois de uma falha limpa o erro e troca o id', async () => {
      const mundo = servidor([recusa(503, 'IA_INDISPONIVEL'), avaliacao()]);
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      await digitar(t.orientacoes, 'Outro foco');
      expect(alertas()).toEqual([]);
      await tocar(t.avaliar);
      const [primeiro, segundo] = mundo.das(ROTA);
      expect(segundo).toMatchObject({ orientacoes: 'Outro foco' });
      expect(segundo.id).not.toBe(primeiro.id);
    });

    it('enquanto avalia, o envio fica bloqueado e um segundo toque não manda outro pedido', async () => {
      let liberar!: (resposta: Response) => void;
      const mundo = servidor([() => new Promise<Response>((resolver) => { liberar = resolver; })]);
      const { t } = await abrir(mundo);

      await act(async () => { void botao(t.avaliar)!.props.onPress(); });
      expect(botao(t.avaliando)!.props.disabled).toBe(true);
      expect(botao(t.cancelar)!.props.disabled).toBe(true);
      await act(async () => { void botao(t.avaliando)!.props.onPress(); });
      await act(async () => { liberar(Response.json(avaliacao())); });

      expect(mundo.das(ROTA)).toHaveLength(1);
      expect(textos()).toContain(t.relatorioTitulo);
    });
  });

  describe('reabrir e recomeçar', () => {
    it('reabre uma avaliação recente, que já usou crédito, sem pedir outra, e ainda decide as propostas pendentes dela', async () => {
      const antiga = decidida(1, 'aprovada', avaliacao({ id: 'avaliacao-antiga' }));
      const mundo = servidor([], { recentes: [antiga], decisoes: [decidida(2, 'rejeitada', antiga)] });
      const { t } = await abrir(mundo);
      const rotuloDaRecente = t.reabrir(new Date(antiga.concluidaEm).toLocaleString('pt-BR'));
      expect(textos()).toContain(t.recentesTitulo);

      await tocar(rotuloDaRecente);

      expect(mundo.das(ROTA)).toEqual([]);
      expect(textos()).toEqual(expect.arrayContaining([t.relatorioTitulo, t.aprovada]));
      await tocar(t.rejeitar(2));
      expect(mundo.rotas()).toContain(decisao(2, 'avaliacao-antiga'));
      expect(textos()).toEqual(expect.arrayContaining([t.aprovada, t.rejeitada]));
    });

    it('se a consulta das recentes falha, a lista só não aparece e o pedido segue disponível', async () => {
      const mundo = servidor([avaliacao()]);
      vi.spyOn(mundo.ia, 'recentes').mockRejectedValue(new Error('fora'));
      const { t } = await abrir(mundo);
      expect(textos()).not.toContain(t.recentesTitulo);
      await tocar(t.avaliar);
      expect(textos()).toContain(t.relatorioTitulo);
    });

    it('pedir outra avaliação volta ao pedido, sem carregar as respostas anteriores', async () => {
      const mundo = servidor([{ id: 'x', estado: 'perguntas', perguntas: ['Qual o objetivo?'] }, avaliacao(), avaliacao({ id: 'avaliacao-2' })]);
      const { t } = await abrir(mundo);
      await tocar(t.avaliar);
      await digitar('Qual o objetivo?', 'Hipertrofia');
      await tocar(t.enviarRespostas);

      await tocar(t.novaAvaliacao);
      expect(textos()).toContain(t.titulo);
      await tocar(t.avaliar);

      expect(mundo.das(ROTA)[2]).toEqual({ id: expect.any(String), vinculoId: vinculo.id });
    });

    it('fechar a avaliação devolve o editor de ficha e o botão da geração com IA', async () => {
      const mundo = servidor([avaliacao()]);
      const { t, p, g } = await abrir(mundo);
      await tocar(t.avaliar);
      await tocar(t.cancelar);
      expect(textos()).not.toContain(t.relatorioTitulo);
      expect(campo(p.nomeFicha)).toBeDefined();
      expect(botao(g.abrir)).toBeDefined();
      expect(botao(t.abrir)).toBeDefined();
    });

    it('com a geração com IA aberta, a avaliação sai da tela; sem o cliente da avaliação o botão não existe', async () => {
      const mundo = servidor([]);
      const { t, g } = await abrir(mundo);
      await tocar(t.cancelar);
      await tocar(g.abrir);
      expect(botao(t.abrir)).toBeUndefined();

      await act(async () => { ui.unmount(); });
      await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={mundo.api} ia={mundo.geracao} />); });
      await tocar(prescricaoText['pt-BR'].publicar);
      await tocar('Ana · ana@example.test');
      expect(botao(g.abrir)).toBeDefined();
      expect(botao(t.abrir)).toBeUndefined();
    });
  });
});
