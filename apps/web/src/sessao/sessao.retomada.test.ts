import { describe, expect, it, vi } from 'vitest';

import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';

import { CHAVE_RENOVACAO, type Guarda, Sessao } from './sessao';

const conta: ContaAtual = {
  id: 'c1', email: 'p@example.test', name: 'P', papel: 'usuario',
  permissoes: { revisarCadastros: false, administrarPiloto: false, acompanharAlunos: true },
};

function guardaCom(token: string): Guarda {
  const dados = new Map([[CHAVE_RENOVACAO, token]]);
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => { dados.set(chave, valor); },
    removeItem: (chave) => { dados.delete(chave); },
  };
}

function apiCom(renovar: ClienteDaApi['renovar']): ClienteDaApi {
  return { login: vi.fn(), renovar, contaAtual: vi.fn(async () => conta) };
}

describe('retomar e renovar a sessão guardada', () => {
  it('duas retomadas ao mesmo tempo usam o token uma vez só', async () => {
    const usados = new Set<string>();
    const renovar = vi.fn(async (token: string) => {
      if (usados.has(token)) throw new ErroDaApi(401, 'x');
      usados.add(token);
      return { accessToken: 'a', refreshToken: 'novo' };
    });
    const guarda = guardaCom('velho');
    const sessao = new Sessao(apiCom(renovar), guarda);

    await Promise.all([sessao.retomar(), sessao.retomar()]);

    expect(renovar).toHaveBeenCalledTimes(1);
    expect(sessao.estado.tipo).toBe('dentro');
    expect(guarda.getItem(CHAVE_RENOVACAO)).toBe('novo');
  });

  it.each([429, 500, 503])('falha passageira (%i) ao retomar mantém o token guardado', async (status) => {
    const guarda = guardaCom('velho');
    const sessao = new Sessao(apiCom(vi.fn(async () => { throw new ErroDaApi(status, 'x'); })), guarda);

    await sessao.retomar();

    expect(sessao.estado).toEqual({ tipo: 'fora', erro: 'servidor' });
    expect(guarda.getItem(CHAVE_RENOVACAO)).toBe('velho');
  });

  it.each([429, 500, 503])('falha passageira (%i) ao renovar não encerra a sessão', async (status) => {
    const renovar = vi.fn()
      .mockResolvedValueOnce({ accessToken: 'a', refreshToken: 'r2' })
      .mockRejectedValue(new ErroDaApi(status, 'x'));
    const guarda = guardaCom('r1');
    const sessao = new Sessao(apiCom(renovar), guarda);
    await sessao.retomar();

    await expect(sessao.renovarAcesso()).rejects.toMatchObject({ status });

    expect(sessao.estado.tipo).toBe('dentro');
    expect(guarda.getItem(CHAVE_RENOVACAO)).toBe('r2');
  });
});
