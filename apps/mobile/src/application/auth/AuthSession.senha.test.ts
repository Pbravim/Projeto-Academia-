import { describe, expect, it, vi } from 'vitest';

import { AuthApiClient } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens } from '../../infrastructure/auth/TokenStore';

import { AuthSession, NotAuthenticatedError } from './AuthSession';
import { falhaDeSenha } from './falhaDeSenha';

const BASE = 'https://academia.example.test/api/v1';
const email = 'conta@example.test';
const senhaFake = (letra: string) => letra.repeat(12);
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub, exp: 4_000_000_000 }))}.s`;
const guardados = (sub = 'u1'): StoredTokens => ({ email, accessToken: jwt(sub), refreshToken: 'antigo' });
const novos = { accessToken: jwt('u1'), refreshToken: 'novo' };
const erroHttp = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status });

async function montar(buscar: typeof fetch, tokens: StoredTokens | null = guardados()) {
  const store = { load: vi.fn(async () => tokens), save: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) };
  const sessao = new AuthSession(new AuthApiClient(BASE, buscar), store);
  await sessao.restore();
  return { sessao, store };
}

describe('AuthSession — recuperar a senha', () => {
  it('pede o código e redefine sem sessão, aceitando respostas sem corpo', async () => {
    const buscar = vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status: 204 }));
    const { sessao } = await montar(buscar, null);
    await sessao.pedirCodigoDeSenha(` ${email} `);
    await sessao.redefinirSenha(` ${email} `, ' abc ', senhaFake('n'));
    expect(buscar.mock.calls.map(([url, init]) => [url, JSON.parse(init!.body as string)])).toEqual([
      [`${BASE}/auth/senha/esqueci`, { email }],
      [`${BASE}/auth/senha/redefinir`, { email, codigo: 'abc', novaSenha: senhaFake('n') }],
    ]);
    expect(sessao.isAuthenticated()).toBe(false);
  });
});

describe('AuthSession — trocar a senha', () => {
  it('envia com a sessão atual e guarda os tokens novos na mesma conta', async () => {
    const buscar = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(novos)));
    const { sessao, store } = await montar(buscar);
    await sessao.trocarSenha(senhaFake('a'), senhaFake('n'));
    const [url, init] = buscar.mock.calls[0];
    expect(url).toBe(`${BASE}/auth/senha/trocar`);
    expect(init!.headers).toMatchObject({ Authorization: `Bearer ${guardados().accessToken}` });
    expect(JSON.parse(init!.body as string)).toEqual({ senhaAtual: senhaFake('a'), novaSenha: senhaFake('n') });
    expect(store.save).toHaveBeenCalledWith({ email, ...novos });
  });

  it('senha atual errada mantém a sessão', async () => {
    const buscar = vi.fn<typeof fetch>().mockResolvedValue(erroHttp(400, { code: 'SENHA_ATUAL_INCORRETA' }));
    const { sessao, store } = await montar(buscar);
    await expect(sessao.trocarSenha('x', senhaFake('n'))).rejects.toMatchObject({ status: 400, code: 'SENHA_ATUAL_INCORRETA' });
    expect(sessao.isAuthenticated()).toBe(true);
    expect(store.save).not.toHaveBeenCalled();
  });

  it('quem saiu da conta durante a troca não volta a entrar pela resposta atrasada', async () => {
    let responder!: (resposta: Response) => void;
    const buscar = vi.fn<typeof fetch>().mockImplementation(() => new Promise((resolve) => { responder = resolve; }));
    const { sessao, store } = await montar(buscar);
    const troca = sessao.trocarSenha(senhaFake('a'), senhaFake('n'));
    await vi.waitFor(() => expect(buscar).toHaveBeenCalled());
    await sessao.logout();
    responder(new Response(JSON.stringify(novos)));
    await expect(troca).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(sessao.isAuthenticated()).toBe(false);
    expect(store.save).not.toHaveBeenCalled();
  });
});

describe('falhaDeSenha', () => {
  const falhaCom = async (resposta: Response) => {
    const cliente = new AuthApiClient(BASE, vi.fn<typeof fetch>().mockResolvedValue(resposta));
    return falhaDeSenha(await cliente.esqueciSenha({ email }).catch((erro: unknown) => erro));
  };

  it('traduz cada recusa da API', async () => {
    expect(await falhaCom(erroHttp(400, { code: 'CODIGO_SENHA_INVALIDO' }))).toBe('codigoInvalido');
    expect(await falhaCom(erroHttp(400, { code: 'SENHA_ATUAL_INCORRETA' }))).toBe('senhaAtual');
    expect(await falhaCom(erroHttp(400))).toBe('dadosInvalidos');
    expect(await falhaCom(erroHttp(401))).toBe('sessaoEncerrada');
    expect(await falhaCom(erroHttp(429))).toBe('muitasTentativas');
    expect(await falhaCom(new Response('<html>', { status: 502 }))).toBe('servidor');
    expect(falhaDeSenha(new TypeError('Network request failed'))).toBe('semResposta');
    expect(falhaDeSenha(new NotAuthenticatedError())).toBe('servidor');
  });
});
