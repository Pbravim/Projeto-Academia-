import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { type ContaAtual, ErroDaApi } from '../../api/cliente';
import { criarApiDePrescricoes, type ApiDePrescricoes } from '../../api/prescricoes';
import { sairDaConta } from '../fichas/montagem';
import { mensagemDaRecusa, Publicacao } from '../fichas/publicacao';
import { Rascunhos } from '../fichas/rascunhos';

import { PublicacaoDoPlano, rascunhosDePlano } from './publicacao';
import { escolherFicha, planoVazio, type RascunhoDoPlano } from './rascunho';

function guarda() {
  const itens = new Map<string, string>();
  return {
    itens,
    get length() { return itens.size; },
    key: (indice: number) => [...itens.keys()][indice] ?? null,
    getItem: (chave: string) => itens.get(chave) ?? null,
    setItem: (chave: string, valor: string) => { itens.set(chave, valor); },
    removeItem: (chave: string) => { itens.delete(chave); },
  };
}

const preencher = (plano: RascunhoDoPlano) => escolherFicha({ ...plano, nome: 'Ciclo' }, 'b1', 'seg', 'f');
const publicado = {
  id: 'p', nome: 'Ciclo', versao: 2, blocos: [{ nome: 'Base', objetivo: 'livre', semanas: 4, regra: 'livre', dias: [] }],
} as unknown as PlanoPrescritoRecebido;

function cenario(plano?: PlanoPrescritoRecebido) {
  const armazem = guarda();
  const api = { publicarPlano: vi.fn().mockResolvedValue({}), atualizarPlano: vi.fn().mockResolvedValue({}) };
  const montagem = { api: api as unknown as ApiDePrescricoes, rascunhos: new Rascunhos(armazem, 'c'), aoEnviar: vi.fn() };
  let n = 0;
  const abrir = () => {
    const publicacao = new PublicacaoDoPlano(montagem, 'v', plano, () => `id-${++n}`);
    publicacao.disponiveis = ['f'];
    return publicacao;
  };
  return { armazem, api, montagem, abrir };
}

describe('publicar plano', () => {
  it('guarda o rascunho, envia uma vez só e o apaga', async () => {
    const { armazem, api, montagem, abrir } = cenario();
    const publicacao = abrir();
    publicacao.alterar(preencher);
    expect([...armazem.itens.keys()]).toEqual(['academia.painel.plano.v1.c.v.nova']);
    await Promise.all([publicacao.publicar(), publicacao.publicar()]);
    expect(api.publicarPlano).toHaveBeenCalledTimes(1);
    expect(api.publicarPlano.mock.calls[0][0]).toMatchObject({ id: 'id-1', vinculoId: 'v', nome: 'Ciclo' });
    expect(montagem.aoEnviar.mock.calls).toEqual([[true], [false]]);
    expect(armazem.itens.size).toBe(0);
  });

  it('não envia com ficha fora da lista nem sem a lista', async () => {
    const { api, abrir } = cenario();
    const publicacao = abrir();
    publicacao.alterar(preencher);
    publicacao.disponiveis = [];
    await publicacao.publicar();
    publicacao.disponiveis = null;
    await publicacao.publicar();
    expect(api.publicarPlano).not.toHaveBeenCalled();
  });

  it('sem resposta, manda conferir, repete com o mesmo id e guarda a falha', async () => {
    const { api, abrir } = cenario();
    api.publicarPlano.mockRejectedValue(new ErroDaApi(0, ''));
    const publicacao = abrir();
    publicacao.alterar(preencher);
    await publicacao.publicar();
    const reaberta = abrir();
    expect(reaberta.estado.falha).toContain('confira em Plano publicado');
    await reaberta.publicar();
    expect(api.publicarPlano.mock.calls.map(([dados]) => dados.id)).toEqual(['id-1', 'id-1']);
  });

  it('o sucesso não apaga um rascunho mudado depois do envio', async () => {
    const { api, montagem, abrir } = cenario();
    let resolver!: (valor: unknown) => void;
    api.publicarPlano.mockReturnValue(new Promise((ok) => { resolver = ok; }));
    const primeira = abrir();
    primeira.alterar(preencher);
    const envio = primeira.publicar();
    abrir().alterar((plano) => ({ ...plano, nome: 'Mais novo' }));
    resolver({});
    await envio;
    expect(rascunhosDePlano(montagem).ler('v')?.nome).toBe('Mais novo');
  });

  it('versão nova pede confirmação, usa a versão de origem e mostra a recusa', async () => {
    const { api, abrir } = cenario(publicado);
    api.atualizarPlano.mockRejectedValue(new ErroDaApi(409, 'O plano mudou.'));
    const publicacao = abrir();
    await publicacao.publicar();
    expect(publicacao.estado.fase).toBe('confirmando');
    expect(api.atualizarPlano).not.toHaveBeenCalled();
    await publicacao.confirmar();
    expect(api.atualizarPlano.mock.calls[0][0]).toBe('p');
    expect(api.atualizarPlano.mock.calls[0][1]).toMatchObject({ versaoBase: 2 });
    expect(publicacao.estado.falha).toBe('O plano mudou.');
  });

  it('sair da conta apaga também os rascunhos de plano', () => {
    const { armazem, abrir } = cenario();
    abrir().alterar(preencher);
    sairDaConta({ id: 'c' } as ContaAtual, armazem, () => {});
    expect(armazem.itens.size).toBe(0);
  });
});

describe('conflito e rascunho sem origem', () => {
  it('no 409 relê o plano e mantém o rascunho', async () => {
    const { api, montagem } = cenario(publicado);
    api.atualizarPlano.mockRejectedValue(new ErroDaApi(409, 'O plano mudou.'));
    const lerPlanos = vi.fn(async () => [{ ...publicado, versao: 3 }]);
    const publicacao = new PublicacaoDoPlano(montagem, 'v', publicado, () => 'i', lerPlanos);
    publicacao.disponiveis = [];
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(publicacao.estado).toMatchObject({ versaoPublicada: 3, falha: 'O plano mudou.', fase: 'editando' });
    expect(publicacao.publicado?.versao).toBe(3);
    expect(publicacao.estado.rascunho.versaoBase).toBe(2);
    publicacao.alterar((plano) => ({ ...plano, nome: 'x' }));
    expect(publicacao.estado.versaoPublicada).toBe(3);
  });

  it('no 409 de ficha também relê, e a falha da releitura não apaga a recusa', async () => {
    const { montagem } = cenario();
    const ficha = { id: 'f', nome: 'A', versao: 1, exercicios: [{ id: 'e', nome: 'S', tipo: 'reps_load' }] } as unknown as PrescricaoRecebida;
    const api = { atualizar: vi.fn().mockRejectedValue(new ErroDaApi(409, 'A ficha mudou.')) };
    const com = { ...montagem, api: api as unknown as ApiDePrescricoes };
    for (const [ler, versao] of [[async () => [{ ...ficha, versao: 2 }], 2], [async () => { throw new Error('x'); }, undefined]] as const) {
      const publicacao = new Publicacao(com, 'v', ficha, () => 'i', ler);
      await publicacao.publicar();
      await publicacao.confirmar();
      expect(publicacao.estado.versaoPublicada).toBe(versao);
      expect(publicacao.estado.falha).toBe('A ficha mudou.');
    }
  });

  it('rascunho de edição sem versão de origem é descartado, de plano e de ficha', () => {
    const { montagem } = cenario();
    const semOrigem = planoVazio();
    rascunhosDePlano(montagem).guardar(semOrigem, 'v', 'p');
    rascunhosDePlano(montagem).guardar(semOrigem, 'v');
    montagem.rascunhos.guardar({ nome: 'x', exercicios: [] }, 'v', 'f');
    expect(rascunhosDePlano(montagem).ler('v', 'p')).toBeNull();
    expect(rascunhosDePlano(montagem).ler('v')).not.toBeNull();
    expect(montagem.rascunhos.ler('v', 'f')).toBeNull();
  });

  it.each([502, 503, 504])('%i manda conferir se já foi publicado', (status) => {
    expect(mensagemDaRecusa(new ErroDaApi(status, ''), 'plano')).toContain('confira em Plano publicado');
    expect(mensagemDaRecusa(new ErroDaApi(status, ''))).toContain('confira em Fichas publicadas');
  });
});

describe('rotas do plano', () => {
  it('publica e cria versão por POST', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    const api = criarApiDePrescricoes('/api/v1', buscar);
    await api.publicarPlano({ id: 'i', vinculoId: 'v', nome: 'n', blocos: [] });
    await api.atualizarPlano('a/b', { versaoBase: 1, nome: 'n', blocos: [] });
    expect(buscar.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ['/api/v1/prescricoes/planos', 'POST'], ['/api/v1/prescricoes/planos/a%2Fb/versoes', 'POST'],
    ]);
    expect(JSON.parse(buscar.mock.calls[1][1]?.body as string)).toEqual({ versaoBase: 1, nome: 'n', blocos: [] });
  });
});
