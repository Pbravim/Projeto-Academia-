import type { GerarTreinoIa } from '@academia/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { GeracaoTreinoIaApi, GeracaoTreinoIaApiError } from './GeracaoTreinoIaApi';

const base = 'https://example.test/api/v1';
const pedido: GerarTreinoIa = { id: 'pedido-1', vinculoId: 'vinculo 1', tipo: 'ficha', disponibilidadeDias: 3 };
const cliente = (fetchFn: typeof fetch) => new GeracaoTreinoIaApi(base, async () => 'token-da-sessao', fetchFn);

describe('GeracaoTreinoIaApi', () => {
  afterEach(() => vi.useRealTimers());

  it('envia o pedido de geração com a sessão e devolve o resultado do servidor', async () => {
    const resultado = { id: 'pedido-1', estado: 'perguntas', perguntas: ['Quantos dias?'] };
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json(resultado));

    expect(await cliente(fetchFn).gerar(pedido)).toEqual(resultado);

    const [url, opcoes] = fetchFn.mock.calls[0];
    expect(url).toBe(`${base}/ia/treinos/geracoes`);
    expect(opcoes).toMatchObject({
      method: 'POST', body: JSON.stringify(pedido), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-da-sessao' },
    });
  });

  it('consulta as propostas recentes do vínculo', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json([]));
    expect(await cliente(fetchFn).recentes('vinculo 1')).toEqual([]);
    const [url, opcoes] = fetchFn.mock.calls[0];
    expect(url).toBe(`${base}/ia/treinos/geracoes?vinculoId=vinculo%201`);
    expect(opcoes?.method).toBeUndefined();
    expect(opcoes?.headers).toEqual({ Authorization: 'Bearer token-da-sessao' });
  });

  it('sessão expirada vira NotAuthenticatedError', async () => {
    await expect(cliente(async () => new Response(null, { status: 401 })).gerar(pedido)).rejects.toBeInstanceOf(NotAuthenticatedError);
  });

  it('recusa do servidor leva o status e o código do motivo', async () => {
    const fetchFn = async () => Response.json({ statusCode: 403, code: 'COTA_IA_SEM_CREDITO', message: 'x' }, { status: 403 });
    const erro = await cliente(fetchFn).gerar(pedido).catch((falha: unknown) => falha);
    expect(erro).toBeInstanceOf(GeracaoTreinoIaApiError);
    expect(erro).toMatchObject({ status: 403, code: 'COTA_IA_SEM_CREDITO' });
  });

  it.each([
    ['sem corpo', () => new Response(null, { status: 503 })],
    ['com corpo ilegível', () => new Response('<html>', { status: 503 })],
    ['com código que não é texto', () => Response.json({ code: 42 }, { status: 503 })],
  ])('recusa %s fica sem código', async (_, resposta) => {
    const erro = await cliente(async () => resposta()).gerar(pedido).catch((falha: unknown) => falha) as GeracaoTreinoIaApiError;
    expect(erro).toMatchObject({ status: 503 });
    expect(erro.code).toBeUndefined();
  });

  it('desiste da geração depois do prazo, abortando a requisição', async () => {
    vi.useFakeTimers();
    let sinal: AbortSignal | undefined;
    const fetchFn = vi.fn<typeof fetch>((_, opcoes) => {
      sinal = opcoes?.signal ?? undefined;
      return new Promise(() => undefined);
    });
    const pendente = cliente(fetchFn).gerar(pedido).catch((falha: unknown) => falha);
    await vi.advanceTimersByTimeAsync(149_000);
    expect(sinal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pendente).toMatchObject({ status: 408 });
    expect(sinal?.aborted).toBe(true);
  });

  it('a consulta das recentes tem prazo curto', async () => {
    vi.useFakeTimers();
    const pendente = cliente(() => new Promise(() => undefined)).recentes('v').catch((falha: unknown) => falha);
    await vi.advanceTimersByTimeAsync(8_500);
    expect(await pendente).toMatchObject({ status: 408 });
  });
});
