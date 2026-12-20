import type { AvaliarTreinoIa } from '@academia/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { AvaliacaoTreinoIaApi, AvaliacaoTreinoIaApiError } from './AvaliacaoTreinoIaApi';

const base = 'https://example.test/api/v1';
const pedido: AvaliarTreinoIa = { id: 'pedido-1', vinculoId: 'vinculo 1', orientacoes: 'Olhe as costas' };
const cliente = (fetchFn: typeof fetch) => new AvaliacaoTreinoIaApi(base, async () => 'token-da-sessao', fetchFn);

describe('AvaliacaoTreinoIaApi', () => {
  afterEach(() => vi.useRealTimers());

  it('envia o pedido de avaliação com a sessão e devolve o resultado do servidor', async () => {
    const resultado = { id: 'pedido-1', estado: 'perguntas', perguntas: ['Qual o objetivo?'] };
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json(resultado));

    expect(await cliente(fetchFn).avaliar(pedido)).toEqual(resultado);

    const [url, opcoes] = fetchFn.mock.calls[0];
    expect(url).toBe(`${base}/ia/treinos/avaliacoes`);
    expect(opcoes).toMatchObject({
      method: 'POST', body: JSON.stringify(pedido), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-da-sessao' },
    });
  });

  it('consulta as avaliações recentes do vínculo', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json([]));
    expect(await cliente(fetchFn).recentes('vinculo 1')).toEqual([]);
    const [url, opcoes] = fetchFn.mock.calls[0];
    expect(url).toBe(`${base}/ia/treinos/avaliacoes?vinculoId=vinculo%201`);
    expect(opcoes?.method).toBeUndefined();
    expect(opcoes?.headers).toEqual({ Authorization: 'Bearer token-da-sessao' });
  });

  it.each(['aprovar', 'rejeitar'] as const)('leva a decisão "%s" de UMA proposta, pelo número, e devolve a avaliação atualizada', async (decisao) => {
    const atualizada = { id: 'avaliacao 1', estado: 'relatorio', propostas: [] };
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json(atualizada));

    expect(await cliente(fetchFn).decidir('avaliacao 1', 2, decisao)).toEqual(atualizada);

    const [url, opcoes] = fetchFn.mock.calls[0];
    expect(url).toBe(`${base}/ia/treinos/avaliacoes/avaliacao%201/propostas/2/decisao`);
    expect(opcoes).toMatchObject({
      method: 'POST', body: JSON.stringify({ decisao }), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-da-sessao' },
    });
  });

  it('sessão expirada vira NotAuthenticatedError', async () => {
    await expect(cliente(async () => new Response(null, { status: 401 })).avaliar(pedido)).rejects.toBeInstanceOf(NotAuthenticatedError);
  });

  it('recusa do servidor leva o status e o código do motivo', async () => {
    const fetchFn = async () => Response.json({ statusCode: 409, code: 'FICHA_ALTERADA_DESDE_A_AVALIACAO', message: 'x' }, { status: 409 });
    const erro = await cliente(fetchFn).decidir('a', 1, 'aprovar').catch((falha: unknown) => falha);
    expect(erro).toBeInstanceOf(AvaliacaoTreinoIaApiError);
    expect(erro).toMatchObject({ status: 409, code: 'FICHA_ALTERADA_DESDE_A_AVALIACAO' });
  });

  it.each([
    ['sem corpo', () => new Response(null, { status: 503 })],
    ['com corpo ilegível', () => new Response('<html>', { status: 503 })],
    ['com código que não é texto', () => Response.json({ code: 42 }, { status: 503 })],
  ])('recusa %s fica sem código', async (_, resposta) => {
    const erro = await cliente(async () => resposta()).avaliar(pedido).catch((falha: unknown) => falha) as AvaliacaoTreinoIaApiError;
    expect(erro).toMatchObject({ status: 503 });
    expect(erro.code).toBeUndefined();
  });

  it('desiste da avaliação depois do prazo, abortando a requisição', async () => {
    vi.useFakeTimers();
    let sinal: AbortSignal | undefined;
    const fetchFn = vi.fn<typeof fetch>((_, opcoes) => {
      sinal = opcoes?.signal ?? undefined;
      return new Promise(() => undefined);
    });
    const pendente = cliente(fetchFn).avaliar(pedido).catch((falha: unknown) => falha);
    await vi.advanceTimersByTimeAsync(149_000);
    expect(sinal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pendente).toMatchObject({ status: 408 });
    expect(sinal?.aborted).toBe(true);
  });

  it.each([
    ['a consulta das recentes', (api: AvaliacaoTreinoIaApi) => api.recentes('v')],
    ['a decisão', (api: AvaliacaoTreinoIaApi) => api.decidir('a', 1, 'rejeitar')],
  ])('%s tem prazo curto', async (_, chamar) => {
    vi.useFakeTimers();
    const pendente = chamar(cliente(() => new Promise(() => undefined))).catch((falha: unknown) => falha);
    await vi.advanceTimersByTimeAsync(8_500);
    expect(await pendente).toMatchObject({ status: 408 });
  });
});
