import { describe, expect, it, vi } from 'vitest';

import { AuthApiClient, AuthApiError } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens } from '../../infrastructure/auth/TokenStore';
import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { SyncApiClient } from '../../infrastructure/sync/SyncApiClient';
import { BackupSyncService } from '../sync/BackupSyncService';

import { AuthSession, NotAuthenticatedError } from './AuthSession';
import { criarBuscaAutenticada } from './buscaAutenticada';

const BASE = 'https://academia.example.test/api/v1';
const email = 'conta@example.test';
const jwt = (sub: string, versao: string, claims: object = {}) => `h.${btoa(JSON.stringify({ sub, exp: 4_000_000_000, ...claims }))}.${versao}`;
const ANTIGO = jwt('u1', 'antigo');
const NOVO = jwt('u1', 'novo');
const recusa = (status = 401) => new Response(null, { status });
const portador = (init?: RequestInit) => (init?.headers as Record<string, string> | undefined)?.Authorization;

/** API falsa: só aceita os tokens de `validos`; a renovação responde o que o teste mandar. */
async function montar(renovar: () => Promise<Response> | Response = () => Response.json({ accessToken: NOVO, refreshToken: 'r2' })) {
  const validos = new Set([NOVO]);
  const guardados: StoredTokens = { email, accessToken: ANTIGO, refreshToken: 'r1' };
  const store = { load: vi.fn(async () => guardados), save: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) };
  const renovacoes = vi.fn(renovar);
  const chamadas = vi.fn((_url: string, init?: RequestInit) => (validos.has(portador(init)?.slice(7) ?? '') ? Response.json({ ok: true }) : recusa()));
  const rede = vi.fn(async (url: string, init?: RequestInit) => (url.endsWith('/auth/refresh') ? renovacoes() : chamadas(url, init))) as unknown as typeof fetch;
  const sessao = new AuthSession(new AuthApiClient(BASE, rede), store);
  await sessao.restore();
  const buscar = criarBuscaAutenticada(sessao, rede);
  const chamar = async () => buscar(`${BASE}/x`, { method: 'POST', body: 'corpo', headers: { Authorization: `Bearer ${await sessao.getAccessToken()}`, 'X-Outro': '1' } });
  return { sessao, store, buscar, chamar, chamadas, renovacoes, validos, rede };
}

describe('busca autenticada', () => {
  it('401: renova uma vez e repete a mesma chamada com o token novo', async () => {
    const { chamar, chamadas, renovacoes, sessao } = await montar();
    expect((await chamar()).status).toBe(200);
    expect(renovacoes).toHaveBeenCalledTimes(1);
    expect(chamadas.mock.calls[1]).toEqual([`${BASE}/x`, { method: 'POST', body: 'corpo', headers: { Authorization: `Bearer ${NOVO}`, 'X-Outro': '1' } }]);
    expect(await sessao.getAccessToken()).toBe(NOVO);
  });

  it('chamadas simultâneas dividem a renovação, inclusive a que recebe o 401 depois de ela terminar', async () => {
    const { chamar, chamadas, renovacoes } = await montar();
    const atrasada = Promise.withResolvers<Response>();
    chamadas.mockImplementationOnce(() => atrasada.promise as unknown as Response);
    const ultima = chamar();
    await vi.waitFor(() => expect(chamadas).toHaveBeenCalledTimes(1));
    const respostas = await Promise.all([chamar(), chamar(), chamar()]);
    atrasada.resolve(recusa());
    expect([...respostas, await ultima].map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(renovacoes).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])('renovação recusada (%i): encerra a sessão e devolve o 401, sem repetir', async (status) => {
    const { chamar, chamadas, sessao, store } = await montar(() => recusa(status));
    const avisado = vi.fn();
    sessao.subscribe(avisado);
    expect((await chamar()).status).toBe(401);
    expect(chamadas).toHaveBeenCalledTimes(1);
    expect(sessao.isAuthenticated()).toBe(false);
    expect(store.clear).toHaveBeenCalledTimes(1);
    expect(avisado).toHaveBeenCalled();
  });

  it('o token novo também recusado: devolve o 401 e para por aí', async () => {
    const { chamar, chamadas, renovacoes, validos } = await montar();
    validos.clear();
    expect((await chamar()).status).toBe(401);
    expect(chamadas).toHaveBeenCalledTimes(2);
    expect(renovacoes).toHaveBeenCalledTimes(1);
  });

  it('falha passageira na renovação mantém a sessão e chega a quem chamou', async () => {
    const semRede = await montar(() => { throw new TypeError('Network request failed'); });
    await expect(semRede.chamar()).rejects.toBeInstanceOf(TypeError);
    expect(semRede.sessao.isAuthenticated()).toBe(true);
    const servidor = await montar(() => recusa(503));
    await expect(servidor.chamar()).rejects.toBeInstanceOf(AuthApiError);
    expect(servidor.sessao.isAuthenticated()).toBe(true);
  });

  it('não repete a chamada de uma conta com o token de outra que entrou durante a espera', async () => {
    const { buscar, chamadas, renovacoes, sessao, rede } = await montar();
    chamadas.mockImplementationOnce(() => recusa());
    vi.mocked(rede).mockImplementationOnce(async (url, init) => {
      const resposta = chamadas(url as string, init);
      vi.mocked(rede).mockResolvedValueOnce(Response.json({ accessToken: jwt('u2', 'x'), refreshToken: 'r9' }));
      await sessao.login('outra@example.test', 'x'.repeat(12));
      return resposta;
    });
    expect((await buscar(`${BASE}/x`, { headers: { Authorization: `Bearer ${ANTIGO}` } })).status).toBe(401);
    expect(chamadas).toHaveBeenCalledTimes(1);
    expect(renovacoes).not.toHaveBeenCalled();
    expect(sessao.email).toBe('outra@example.test');
  });

  it('quem saiu da conta durante a espera não tem a chamada repetida', async () => {
    const { chamadas, renovacoes, sessao, buscar } = await montar();
    await sessao.logout();
    expect((await buscar(`${BASE}/x`, { headers: { Authorization: `Bearer ${ANTIGO}` } })).status).toBe(401);
    expect(chamadas).toHaveBeenCalledTimes(1);
    expect(renovacoes).not.toHaveBeenCalled();
  });

  it('chamada sem token e resposta que não é 401 passam direto', async () => {
    const { buscar, renovacoes, chamadas } = await montar();
    expect((await buscar(`${BASE}/publica`)).status).toBe(401);
    chamadas.mockImplementationOnce(() => recusa(403));
    expect((await buscar(`${BASE}/x`, { headers: { Authorization: `Bearer ${ANTIGO}` } })).status).toBe(403);
    expect(renovacoes).not.toHaveBeenCalled();
  });
});

describe('quem usa a renovação após o 401', () => {
  const backup = ({ sessao, buscar }: Awaited<ReturnType<typeof montar>>) => {
    const cliente = new SyncApiClient(BASE, () => sessao.getAccessToken(), buscar);
    return new BackupSyncService(sessao, { run: async () => { await cliente.sync({} as never); } });
  };

  it('backup: continua se a renovação vale e avisa sessão expirada se ela é recusada', async () => {
    expect((await backup(await montar()).syncNow()).status).toBe('synced');
    expect((await backup(await montar(() => recusa())).syncNow()).status).toBe('auth-expired');
  });

  it('trocar a senha: renova e repete; com a renovação recusada, a sessão acaba', async () => {
    const { sessao, chamadas } = await montar();
    const trocados = { accessToken: jwt('u1', 'trocado'), refreshToken: 'r3' };
    chamadas.mockImplementationOnce(() => recusa()).mockImplementationOnce(() => Response.json(trocados));
    await sessao.trocarSenha('a'.repeat(12), 'n'.repeat(12));
    expect(chamadas.mock.calls.map(([, init]) => portador(init))).toEqual([`Bearer ${ANTIGO}`, `Bearer ${NOVO}`]);
    expect(await sessao.getAccessToken()).toBe(trocados.accessToken);

    const encerrada = await montar(() => recusa());
    await expect(encerrada.sessao.trocarSenha('a'.repeat(12), 'n'.repeat(12))).rejects.toMatchObject({ status: 401 });
    expect(encerrada.sessao.isAuthenticated()).toBe(false);
  });

  it('anexo do chat, que não passa pelo fetch: renova e reenvia a mesma tentativa', async () => {
    const enviarAnexo = async ({ sessao }: Awaited<ReturnType<typeof montar>>) => {
      const transmitir = vi.fn(async ({ token }: { token: string; tentativaId: string }) => (
        token === NOVO ? { status: 201, corpo: '{"id":"m1"}' } : { status: 401, corpo: '{}' }));
      const api = new ChatAcompanhamentoApi(BASE, () => sessao.getAccessToken(), vi.fn(), undefined, { transmitir } as never, sessao);
      const arquivo = { uri: 'file:///a.pdf', tipo: 'application/pdf' as const, tamanho: 1 };
      return { transmitir, envio: api.enviarAnexo('aluno', 'v1', 't1', arquivo) };
    };
    const { transmitir, envio } = await enviarAnexo(await montar());
    await expect(envio).resolves.toEqual({ id: 'm1' });
    expect(transmitir.mock.calls.map(([{ token, tentativaId }]) => [token, tentativaId])).toEqual([[ANTIGO, 't1'], [NOVO, 't1']]);
    await expect((await enviarAnexo(await montar(() => recusa()))).envio).rejects.toBeInstanceOf(NotAuthenticatedError);
  });
});

describe('entrar com o e-mail em outra caixa', () => {
  const entrarCom = async (digitado: string, claims: object) => {
    const { sessao, chamadas } = await montar();
    chamadas.mockImplementationOnce(() => Response.json({ accessToken: jwt('u1', 'x', claims), refreshToken: 'r' }));
    await sessao.login(digitado, 'x'.repeat(12));
    return sessao.email;
  };

  it('guarda o endereço cadastrado: o backup não confunde a mesma pessoa com outra conta', async () => {
    expect(await entrarCom(' CONTA@example.test', { email })).toBe(email);
    expect(await entrarCom(email, {})).toBe(email);
  });
});
