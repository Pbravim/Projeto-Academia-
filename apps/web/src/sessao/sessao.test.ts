import { describe, expect, it, vi } from 'vitest';

import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';
import { areasDoPainel } from '../telas/Painel';

import { CHAVE_RENOVACAO, erroDeEntrada, type Guarda, Sessao, temAcessoAoPainel } from './sessao';

const conta = (over: Partial<ContaAtual> = {}): ContaAtual => ({
  id: 'u1', email: 'ana@x.com', name: 'Ana', papel: 'administrador',
  permissoes: { revisarCadastros: true, administrarPiloto: true }, ...over,
});
const semAcesso = conta({ papel: 'usuario', permissoes: { revisarCadastros: false, administrarPiloto: false } });

function guardaFalsa(inicial: Record<string, string> = {}): Guarda & { dados: Map<string, string> } {
  const dados = new Map(Object.entries(inicial));
  return {
    dados,
    getItem: (k) => dados.get(k) ?? null,
    setItem: (k, v) => { dados.set(k, v); },
    removeItem: (k) => { dados.delete(k); },
  };
}

function apiFalsa(over: Partial<ClienteDaApi> = {}): ClienteDaApi {
  return {
    login: vi.fn(async () => ({ accessToken: 'a1', refreshToken: 'r1' })),
    renovar: vi.fn(async () => ({ accessToken: 'a2', refreshToken: 'r2' })),
    contaAtual: vi.fn(async () => conta()),
    ...over,
  };
}

describe('Sessao', () => {
  it('entrar com conta de administrador abre o painel e guarda só o token de renovação', async () => {
    const guarda = guardaFalsa();
    const sessao = new Sessao(apiFalsa(), guarda);
    const ouvinte = vi.fn();
    sessao.acompanhar(ouvinte);
    await sessao.entrar('ana@x.com', 'segredo');
    expect(sessao.estado).toEqual({ tipo: 'dentro', conta: conta() });
    expect(sessao.tokenDeAcesso()).toBe('a1');
    expect([...guarda.dados]).toEqual([[CHAVE_RENOVACAO, 'r1']]);
    expect(ouvinte).toHaveBeenCalled();
  });

  it('conta sem permissão no painel não entra e não deixa token guardado', async () => {
    const guarda = guardaFalsa();
    const sessao = new Sessao(apiFalsa({ contaAtual: vi.fn(async () => semAcesso) }), guarda);
    await sessao.entrar('joao@x.com', 'segredo');
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: 'sem-acesso' });
    expect(sessao.tokenDeAcesso()).toBeNull();
    expect(guarda.dados.size).toBe(0);
  });

  it('senha errada, rede fora e erro do servidor viram mensagens diferentes', async () => {
    const falha = (status: number) => new Sessao(apiFalsa({ login: vi.fn(async () => { throw new ErroDaApi(status, 'x'); }) }), guardaFalsa());
    const estados = [];
    for (const status of [401, 0, 500]) {
      const sessao = falha(status);
      await sessao.entrar('a@x.com', 'x');
      estados.push(sessao.estado);
    }
    expect(estados).toEqual([
      { tipo: 'fora', erro: 'credenciais' }, { tipo: 'fora', erro: 'rede' }, { tipo: 'fora', erro: 'servidor' },
    ]);
    expect(erroDeEntrada(new Error('qualquer'))).toBe('servidor');
  });

  it('retomar sem nada guardado vai para a tela de entrada', async () => {
    const api = apiFalsa();
    const sessao = new Sessao(api, guardaFalsa());
    expect(sessao.estado).toEqual({ tipo: 'carregando' });
    await sessao.retomar();
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: null });
    expect(api.renovar).not.toHaveBeenCalled();
  });

  it('retomar renova a sessão guardada e troca o token de renovação', async () => {
    const guarda = guardaFalsa({ [CHAVE_RENOVACAO]: 'r1' });
    const sessao = new Sessao(apiFalsa(), guarda);
    await sessao.retomar();
    expect(sessao.estado.tipo).toBe('dentro');
    expect(guarda.dados.get(CHAVE_RENOVACAO)).toBe('r2');
  });

  it('sessão guardada vencida é descartada; sem rede ela fica para a próxima tentativa', async () => {
    const vencida = guardaFalsa({ [CHAVE_RENOVACAO]: 'r1' });
    const a = new Sessao(apiFalsa({ renovar: vi.fn(async () => { throw new ErroDaApi(401, 'x'); }) }), vencida);
    await a.retomar();
    expect(a.estado).toEqual({ tipo: 'fora', erro: null });
    expect(vencida.dados.size).toBe(0);

    const semRede = guardaFalsa({ [CHAVE_RENOVACAO]: 'r1' });
    const b = new Sessao(apiFalsa({ renovar: vi.fn(async () => { throw new ErroDaApi(0, 'x'); }) }), semRede);
    await b.retomar();
    expect(b.estado).toEqual({ tipo: 'fora', erro: 'rede' });
    expect(semRede.dados.get(CHAVE_RENOVACAO)).toBe('r1');
  });

  it('sair limpa tudo e para de avisar quem cancelou o acompanhamento', async () => {
    const guarda = guardaFalsa();
    const sessao = new Sessao(apiFalsa(), guarda);
    await sessao.entrar('ana@x.com', 'segredo');
    const ouvinte = vi.fn();
    const cancelar = sessao.acompanhar(ouvinte);
    cancelar();
    sessao.sair();
    expect(sessao.estado).toEqual({ tipo: 'fora', erro: null });
    expect(sessao.tokenDeAcesso()).toBeNull();
    expect(guarda.dados.size).toBe(0);
    expect(ouvinte).not.toHaveBeenCalled();
  });
});

describe('acesso ao painel', () => {
  it('administrador e contas com alguma permissão entram; conta comum não', () => {
    expect(temAcessoAoPainel(conta())).toBe(true);
    expect(temAcessoAoPainel(conta({ papel: 'usuario', permissoes: { revisarCadastros: true, administrarPiloto: false } }))).toBe(true);
    expect(temAcessoAoPainel(semAcesso)).toBe(false);
  });

  it('cada área do painel segue a permissão correspondente', () => {
    const areas = areasDoPainel(conta({ papel: 'usuario', permissoes: { revisarCadastros: true, administrarPiloto: false } }));
    expect(areas.map((a) => a.liberada)).toEqual([true, false]);
  });
});
