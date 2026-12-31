import { describe, expect, it, vi } from 'vitest';

import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';

import { CHAVE_RENOVACAO, type Guarda, Sessao } from './sessao';

const contaDe = (id: string): ContaAtual => ({
  id, email: `${id}@example.test`, name: id, papel: 'usuario',
  permissoes: { revisarCadastros: false, administrarPiloto: false, acompanharAlunos: true },
});

function guardaCom(token?: string): Guarda & { ver(): string | null } {
  const dados = new Map<string, string>(token ? [[CHAVE_RENOVACAO, token]] : []);
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => { dados.set(chave, valor); },
    removeItem: (chave) => { dados.delete(chave); },
    ver: () => dados.get(CHAVE_RENOVACAO) ?? null,
  };
}

/** Uma promessa que o teste resolve quando quer: a resposta atrasada do servidor. */
function adiada<T>() {
  let resolver!: (valor: T) => void;
  let rejeitar!: (erro: unknown) => void;
  const promessa = new Promise<T>((ok, falha) => { resolver = ok; rejeitar = falha; });
  return { promessa, resolver, rejeitar };
}

type Tokens = { accessToken: string; refreshToken: string };

/** Conta A dentro, com uma renovação presa no servidor. */
async function sessaoDeAComRenovacaoPresa() {
  const renovacao = adiada<Tokens>();
  const api: ClienteDaApi = {
    login: vi.fn(async (email: string) => ({ accessToken: `acesso-${email}`, refreshToken: `renova-${email}` })),
    renovar: vi.fn(() => renovacao.promessa),
    contaAtual: vi.fn(async (acesso: string) => contaDe(acesso.includes('b@') ? 'b' : 'a')),
  };
  const guarda = guardaCom();
  const sessao = new Sessao(api, guarda);
  await sessao.entrar('a@x', 'senha');
  const pedido = sessao.renovarAcesso();
  return { api, guarda, sessao, renovacao, pedido };
}

describe('resposta atrasada de uma sessão que já acabou', () => {
  it('sair durante uma renovação: a resposta que chega depois não guarda token nem reabre a sessão', async () => {
    const { guarda, sessao, renovacao, pedido } = await sessaoDeAComRenovacaoPresa();
    sessao.sair();
    renovacao.resolver({ accessToken: 'acesso-novo-de-a', refreshToken: 'renova-novo-de-a' });

    await expect(pedido).resolves.toBeNull();
    expect(guarda.ver()).toBeNull();
    expect(sessao.tokenDeAcesso()).toBeNull();
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: null });
  });

  it('A sai e B entra: a renovação atrasada de A não troca os tokens de B', async () => {
    const { guarda, sessao, renovacao, pedido } = await sessaoDeAComRenovacaoPresa();
    sessao.sair();
    await sessao.entrar('b@x', 'senha');
    renovacao.resolver({ accessToken: 'acesso-novo-de-a', refreshToken: 'renova-novo-de-a' });
    await pedido;

    expect(sessao.estado).toMatchObject({ tipo: 'dentro', conta: { id: 'b' } });
    expect(sessao.tokenDeAcesso()).toBe('acesso-b@x');
    expect(guarda.ver()).toBe('renova-b@x');
  });

  it('A sai e B entra: a renovação de A recusada depois não derruba B', async () => {
    const { guarda, sessao, renovacao, pedido } = await sessaoDeAComRenovacaoPresa();
    sessao.sair();
    await sessao.entrar('b@x', 'senha');
    renovacao.rejeitar(new ErroDaApi(401, 'x'));
    await expect(pedido).resolves.toBeNull();

    expect(sessao.estado).toMatchObject({ tipo: 'dentro', conta: { id: 'b' } });
    expect(guarda.ver()).toBe('renova-b@x');
  });

  it('B não divide a renovação que A deixou em andamento', async () => {
    const { api, sessao } = await sessaoDeAComRenovacaoPresa();
    sessao.sair();
    await sessao.entrar('b@x', 'senha');
    vi.mocked(api.renovar).mockResolvedValueOnce({ accessToken: 'acesso-b2', refreshToken: 'renova-b2' });

    await expect(sessao.renovarAcesso()).resolves.toBe('acesso-b2');
    expect(api.renovar).toHaveBeenLastCalledWith('renova-b@x');
  });

  it('sair enquanto a página ainda retoma a sessão guardada: a retomada não entra depois', async () => {
    const renovacao = adiada<Tokens>();
    const api: ClienteDaApi = { login: vi.fn(), renovar: vi.fn(() => renovacao.promessa), contaAtual: vi.fn(async () => contaDe('a')) };
    const guarda = guardaCom('velho');
    const sessao = new Sessao(api, guarda);
    const retomada = sessao.retomar();
    sessao.sair();
    renovacao.resolver({ accessToken: 'a', refreshToken: 'novo' });
    await retomada;

    expect(sessao.estado.tipo).toBe('fora');
    expect(guarda.ver()).toBeNull();
    expect(api.contaAtual).not.toHaveBeenCalled();
  });

  it('entrar com outra conta enquanto a consulta da primeira ainda não voltou: vale a última', async () => {
    const contaDeA = adiada<ContaAtual>();
    const api: ClienteDaApi = {
      login: vi.fn(async (email: string) => ({ accessToken: `acesso-${email}`, refreshToken: `renova-${email}` })),
      renovar: vi.fn(),
      contaAtual: vi.fn((acesso: string) => acesso.includes('a@') ? contaDeA.promessa : Promise.resolve(contaDe('b'))),
    };
    const guarda = guardaCom();
    const sessao = new Sessao(api, guarda);
    const primeira = sessao.entrar('a@x', 'senha');
    await sessao.entrar('b@x', 'senha');
    contaDeA.resolver(contaDe('a'));
    await primeira;

    expect(sessao.estado).toMatchObject({ tipo: 'dentro', conta: { id: 'b' } });
    expect(guarda.ver()).toBe('renova-b@x');
  });
});

describe('retomada com falha logo depois de renovar', () => {
  it('a consulta da conta falha de passagem: o token novo fica guardado, não o que já foi gasto', async () => {
    const api: ClienteDaApi = {
      login: vi.fn(), renovar: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'novo' })),
      contaAtual: vi.fn(async () => { throw new ErroDaApi(503, 'x'); }),
    };
    const guarda = guardaCom('velho');
    const sessao = new Sessao(api, guarda);
    await sessao.retomar();

    expect(sessao.estado).toEqual({ tipo: 'fora', erro: 'servidor' });
    expect(guarda.ver()).toBe('novo');
  });

  it('conta sem acesso ao painel: o token novo é descartado', async () => {
    const semAcesso = { ...contaDe('a'), permissoes: { revisarCadastros: false, administrarPiloto: false } } as ContaAtual;
    const api: ClienteDaApi = {
      login: vi.fn(), renovar: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'novo' })), contaAtual: vi.fn(async () => semAcesso),
    };
    const guarda = guardaCom('velho');
    const sessao = new Sessao(api, guarda);
    await sessao.retomar();

    expect(sessao.estado).toEqual({ tipo: 'fora', erro: 'sem-acesso' });
    expect(guarda.ver()).toBeNull();
  });

  it('resposta que não é da API (corpo cortado, página de proxy) não encerra a sessão', async () => {
    const api: ClienteDaApi = { login: vi.fn(), renovar: vi.fn(async () => { throw new SyntaxError('json'); }), contaAtual: vi.fn() };
    const guarda = guardaCom('velho');
    const sessao = new Sessao(api, guarda);
    await sessao.retomar();

    expect(guarda.ver()).toBe('velho');
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: 'servidor' });
  });
});
