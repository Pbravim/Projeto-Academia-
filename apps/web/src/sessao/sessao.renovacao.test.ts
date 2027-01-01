import { describe, expect, it, vi } from 'vitest';

import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';

import { CHAVE_RENOVACAO, type Guarda, Sessao } from './sessao';

const conta: ContaAtual = {
  id: 'u1', email: 'ana@x.com', name: 'Ana', papel: 'administrador',
  permissoes: { revisarCadastros: true, administrarPiloto: true },
};

function guardaFalsa(): Guarda & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return { dados, getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => { dados.set(k, v); }, removeItem: (k) => { dados.delete(k); } };
}

async function dentro(renovar: ClienteDaApi['renovar']) {
  const guarda = guardaFalsa();
  const api: ClienteDaApi = {
    login: async () => ({ accessToken: 'a1', refreshToken: 'r1' }),
    renovar,
    contaAtual: async () => conta,
  };
  const sessao = new Sessao(api, guarda);
  await sessao.entrar('ana@x.com', 'senha');
  return { sessao, guarda };
}

describe('renovar o token de acesso durante o uso', () => {
  it('troca os dois tokens e mantém a pessoa dentro', async () => {
    const renovar = vi.fn(async () => ({ accessToken: 'a2', refreshToken: 'r2' }));
    const { sessao, guarda } = await dentro(renovar);

    await expect(sessao.renovarAcesso()).resolves.toBe('a2');
    expect(renovar).toHaveBeenCalledWith('r1');
    expect(sessao.tokenDeAcesso()).toBe('a2');
    expect(guarda.dados.get(CHAVE_RENOVACAO)).toBe('r2');
    expect(sessao.estado.tipo).toBe('dentro');
  });

  it('chamadas simultâneas dividem uma renovação só', async () => {
    const renovar = vi.fn(async () => ({ accessToken: 'a2', refreshToken: 'r2' }));
    const { sessao } = await dentro(renovar);

    await expect(Promise.all([sessao.renovarAcesso(), sessao.renovarAcesso()])).resolves.toEqual(['a2', 'a2']);
    expect(renovar).toHaveBeenCalledTimes(1);

    await sessao.renovarAcesso();
    expect(renovar).toHaveBeenCalledTimes(2);
    expect(renovar).toHaveBeenLastCalledWith('r2');
  });

  it('renovação recusada encerra a sessão', async () => {
    const { sessao, guarda } = await dentro(async () => { throw new ErroDaApi(401, 'x'); });

    await expect(sessao.renovarAcesso()).resolves.toBeNull();
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: null });
    expect(sessao.tokenDeAcesso()).toBeNull();
    expect(guarda.dados.has(CHAVE_RENOVACAO)).toBe(false);
  });

  it('sem rede, a sessão continua e a falha chega a quem chamou', async () => {
    const { sessao, guarda } = await dentro(async () => { throw new ErroDaApi(0, 'Sem resposta do servidor.'); });

    await expect(sessao.renovarAcesso()).rejects.toMatchObject({ status: 0 });
    expect(sessao.estado.tipo).toBe('dentro');
    expect(guarda.dados.get(CHAVE_RENOVACAO)).toBe('r1');
  });

  it('sem token de renovação guardado, encerra a sessão', async () => {
    const renovar = vi.fn(async () => ({ accessToken: 'a2', refreshToken: 'r2' }));
    const { sessao, guarda } = await dentro(renovar);
    guarda.dados.clear();

    await expect(sessao.renovarAcesso()).resolves.toBeNull();
    expect(renovar).not.toHaveBeenCalled();
    expect(sessao.estado.tipo).toBe('fora');
  });
});
