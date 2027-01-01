import type { PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { AuthSession } from '../../application/auth/AuthSession';
import { criarBuscaAutenticada } from '../../application/auth/buscaAutenticada';
import { createTestDatabase } from '../../test/db-setup';
import { AuthApiClient } from '../auth/AuthApiClient';

import { PrescricoesApi } from './PrescricoesApi';
import { PrescricoesOffline } from './PrescricoesOffline';
import { SQLitePrescricoesLocais } from './SQLitePrescricoesLocais';

/**
 * Em modo avião a tela dizia "Não foi possível consultar agora" com as fichas guardadas no aparelho: o `fetch` do Expo
 * não lança TypeError. Aqui a busca, a sessão e o cliente são os de verdade; só o `fetch` é trocado.
 */

const ficha: PrescricaoRecebida = {
  id: 'ficha', vinculoId: 'vinculo', versao: 1, publicadaEm: '2026-11-28T15:00:00.000Z', nome: 'Treino A',
  aluno: { id: 'aluno', nome: 'Aluno' }, autor: { id: 'personal', nome: 'Personal' },
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }],
};

const jwt = (exp: number) => `x.${Buffer.from(JSON.stringify({ sub: 'aluno', exp })).toString('base64url')}.x`;
const semRede = () => Promise.reject(new Error('fetch failed: Unable to resolve host "api.exemplo": No address associated with hostname'));
const json = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200 });

async function montar(agora: () => number) {
  const rede = vi.fn<typeof fetch>();
  const sessao = new AuthSession(new AuthApiClient('https://api.exemplo', rede), {
    load: async () => ({ email: 'a@exemplo', accessToken: jwt(1_000), refreshToken: 'r' }), save: async () => {}, clear: async () => {},
  }, agora);
  await sessao.restore();
  const api = new PrescricoesApi('https://api.exemplo', () => sessao.getAccessToken(), criarBuscaAutenticada(sessao, rede));
  const offline = new PrescricoesOffline(new SQLitePrescricoesLocais(createTestDatabase()), () => 'aluno', () => api);
  return { offline, rede };
}

describe('Fichas recebidas em modo avião', () => {
  it.each([
    ['com o acesso ainda válido', 0],
    ['com o acesso vencido (a renovação também não sai)', 2_000_000],
  ])('%s, mostra as fichas guardadas', async (_caso, depois) => {
    let agora = 0;
    const { offline, rede } = await montar(() => agora);
    rede.mockResolvedValueOnce(json([ficha]));
    await expect(offline.recebidas()).resolves.toEqual([ficha]);

    agora = depois;
    rede.mockImplementation(semRede);
    await expect(offline.recebidas()).resolves.toEqual([ficha]);
    await expect(offline.consultar('ficha')).resolves.toEqual(ficha);
    await expect(offline.historico('ficha')).resolves.toEqual([]);
  });

  it('o pedido cancelado pelo prazo também mostra as guardadas', async () => {
    const { offline, rede } = await montar(() => 0);
    rede.mockResolvedValueOnce(json([ficha]));
    await offline.recebidas();
    rede.mockRejectedValue(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    await expect(offline.recebidas()).resolves.toEqual([ficha]);
  });
});
