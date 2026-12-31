import { describe, expect, it, vi } from 'vitest';

import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';

import { CHAVE_RENOVACAO, type Guarda, Sessao } from './sessao';

const conta: ContaAtual = {
  id: 'c1', email: 'p@example.test', name: 'P', papel: 'administrador',
  permissoes: { revisarCadastros: true, administrarPiloto: true },
};

function guardaCom(token?: string): Guarda {
  const dados = new Map(token ? [[CHAVE_RENOVACAO, token]] : []);
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => { dados.set(chave, valor); },
    removeItem: (chave) => { dados.delete(chave); },
  };
}

const falha = (status: number) => vi.fn(async (): Promise<never> => { throw new ErroDaApi(status, 'x'); });

function montar(over: Partial<ClienteDaApi>, guarda = guardaCom('velho')) {
  const api: ClienteDaApi = {
    login: vi.fn(async () => ({ accessToken: 'a2', refreshToken: 'da-entrada' })),
    renovar: vi.fn(async () => ({ accessToken: 'a1', refreshToken: 'renovado' })),
    contaAtual: vi.fn(async () => conta),
    ...over,
  };
  return { sessao: new Sessao(api, guarda), guarda };
}

describe('tentar de novo retomar a sessão guardada', () => {
  it.each([0, 429, 503])('depois de uma falha passageira (%i) dá para retomar e entrar', async (status) => {
    const renovar = vi.fn()
      .mockRejectedValueOnce(new ErroDaApi(status, 'x'))
      .mockResolvedValue({ accessToken: 'a1', refreshToken: 'renovado' });
    const { sessao } = montar({ renovar });
    await sessao.retomar();
    expect(sessao.podeRetomar).toBe(true);

    await sessao.retomar();

    expect(sessao.estado.tipo).toBe('dentro');
    expect(sessao.podeRetomar).toBe(false);
  });

  it('token recusado não deixa o que retomar', async () => {
    const { sessao } = montar({ renovar: falha(401) });
    await sessao.retomar();
    expect(sessao.podeRetomar).toBe(false);
  });

  it('sem token guardado não há o que retomar', async () => {
    const { sessao } = montar({}, guardaCom());
    await sessao.retomar();
    expect(sessao.podeRetomar).toBe(false);
  });

  it.each([0, 401, 500])('entrada manual que falha (%i) não joga fora a sessão guardada', async (status) => {
    const { sessao, guarda } = montar({ renovar: falha(503), login: falha(status) });
    await sessao.retomar();

    await sessao.entrar('p@example.test', 'senha');

    expect(sessao.estado.tipo).toBe('fora');
    expect(sessao.podeRetomar).toBe(true);
    expect(guarda.getItem(CHAVE_RENOVACAO)).toBe('velho');
  });

  it('entrada manual que dá certo substitui a sessão guardada', async () => {
    const { sessao, guarda } = montar({ renovar: falha(503) });
    await sessao.retomar();

    await sessao.entrar('p@example.test', 'senha');

    expect(sessao.estado.tipo).toBe('dentro');
    expect(guarda.getItem(CHAVE_RENOVACAO)).toBe('da-entrada');
  });
});
