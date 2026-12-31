import type { PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { type ContaAtual, ErroDaApi } from '../../api/cliente';
import type { ApiDePrescricoes } from '../../api/prescricoes';

import { montagemDeFichas } from './montagem';
import { Publicacao } from './publicacao';
import { adicionar, type Rascunho } from './rascunho';
import { Rascunhos } from './rascunhos';

function guarda() {
  const itens = new Map<string, string>();
  return {
    itens,
    getItem: (chave: string) => itens.get(chave) ?? null,
    setItem: (chave: string, valor: string) => { itens.set(chave, valor); },
    removeItem: (chave: string) => { itens.delete(chave); },
  };
}

const preencher = (r: Rascunho) => adicionar({ ...r, nome: 'Treino' }, { id: 'e', nome: 'Supino', tipo: 'reps_load' });
const ficha = {
  id: 'f', nome: 'Treino', versao: 2, exercicios: [{ id: 'e', nome: 'Supino', tipo: 'reps_load' }],
} as PrescricaoRecebida;

function cenario(publicada?: PrescricaoRecebida) {
  const armazem = guarda();
  const api = { catalogo: vi.fn(), publicar: vi.fn().mockResolvedValue({}), atualizar: vi.fn().mockResolvedValue({}) };
  const montagem = { api: api as unknown as ApiDePrescricoes, rascunhos: new Rascunhos(armazem, 'conta') };
  let n = 0;
  const abrir = () => new Publicacao(montagem, 'v', publicada, () => `id-${++n}`);
  return { armazem, api, montagem, abrir };
}

describe('rascunho no navegador', () => {
  it('é guardado a cada mudança, restaurado ao reabrir e apagado ao descartar', () => {
    const { armazem, abrir } = cenario();
    const primeira = abrir();
    expect(primeira.estado.guardado).toBe('intacto');
    expect(armazem.itens.size).toBe(0);
    primeira.alterar(preencher);
    expect([...armazem.itens.keys()]).toEqual(['academia.painel.ficha.conta.v.nova']);
    const reaberta = abrir();
    expect(reaberta.estado).toMatchObject({ guardado: 'guardado', rascunho: { nome: 'Treino' } });
    reaberta.descartar();
    expect(armazem.itens.size).toBe(0);
  });

  it('não mistura contas, e conteúdo estragado é ignorado', () => {
    const armazem = guarda();
    new Rascunhos(armazem, 'um').guardar({ nome: 'x', exercicios: [] }, 'v');
    expect(new Rascunhos(armazem, 'outro').ler('v')).toBeNull();
    armazem.setItem('academia.painel.ficha.um.v.nova', '{"nome":1}');
    expect(new Rascunhos(armazem, 'um').ler('v')).toBeNull();
    armazem.setItem('academia.painel.ficha.um.v.nova', 'não é json');
    expect(new Rascunhos(armazem, 'um').ler('v')).toBeNull();
  });

  it('avisa quando o navegador não deixa guardar', () => {
    const { montagem } = cenario();
    const cheia = new Rascunhos({ ...guarda(), setItem: () => { throw new Error('cheio'); } }, 'conta');
    const publicacao = new Publicacao({ ...montagem, rascunhos: cheia }, 'v');
    publicacao.alterar(preencher);
    expect(publicacao.estado.guardado).toBe('falhou');
  });
});

describe('publicar ficha nova', () => {
  it('não envia com campos faltando', async () => {
    const { api, abrir } = cenario();
    await abrir().publicar();
    expect(api.publicar).not.toHaveBeenCalled();
  });

  it('envia uma vez só, apaga o rascunho e não envia de novo', async () => {
    const { api, armazem, abrir } = cenario();
    const publicacao = abrir();
    publicacao.alterar(preencher);
    await Promise.all([publicacao.publicar(), publicacao.publicar()]);
    await publicacao.publicar();
    expect(api.publicar).toHaveBeenCalledTimes(1);
    expect(api.publicar).toHaveBeenCalledWith({ id: 'id-1', vinculoId: 'v', nome: 'Treino', exercicioIds: ['e'] });
    expect(publicacao.estado.fase).toBe('publicada');
    expect(armazem.itens.size).toBe(0);
  });

  it('na recusa mostra a mensagem e repete com o mesmo id, até o conteúdo mudar', async () => {
    const { api, abrir } = cenario();
    api.publicar.mockRejectedValue(new ErroDaApi(403, 'Vínculo sem atendimento.'));
    const publicacao = abrir();
    publicacao.alterar(preencher);
    await publicacao.publicar();
    expect(publicacao.estado).toMatchObject({ fase: 'editando', falha: 'Vínculo sem atendimento.', guardado: 'guardado' });
    await abrir().publicar();
    publicacao.alterar((r) => ({ ...r, nome: 'Outro' }));
    await publicacao.publicar();
    expect(api.publicar.mock.calls.map(([dados]) => dados.id)).toEqual(['id-1', 'id-1', 'id-2']);
  });

  it.each([[0, 'Sem resposta do servidor. Confira a conexão e publique de novo.'], [500, 'Não foi possível publicar a ficha. Tente de novo.']])(
    'falha %s tem mensagem própria', async (status, mensagem) => {
      const { api, abrir } = cenario();
      api.publicar.mockRejectedValue(new ErroDaApi(status, 'interno'));
      const publicacao = abrir();
      publicacao.alterar(preencher);
      await publicacao.publicar();
      expect(publicacao.estado.falha).toBe(mensagem);
    });
});

describe('nova versão de ficha publicada', () => {
  it('pede confirmação antes de enviar, e permite desistir', async () => {
    const { api, abrir } = cenario(ficha);
    const publicacao = abrir();
    await publicacao.confirmar();
    await publicacao.publicar();
    expect(publicacao.estado.fase).toBe('confirmando');
    publicacao.cancelar();
    expect(publicacao.estado.fase).toBe('editando');
    expect(api.atualizar).not.toHaveBeenCalled();
    await publicacao.publicar();
    await Promise.all([publicacao.confirmar(), publicacao.confirmar()]);
    expect(api.atualizar).toHaveBeenCalledTimes(1);
    expect(api.atualizar).toHaveBeenCalledWith('f', { nome: 'Treino', exercicioIds: ['e'], versaoBase: 2 });
    expect(api.publicar).not.toHaveBeenCalled();
  });

  it('mantém a versão de origem do rascunho e mostra o conflito', async () => {
    const { api, montagem, abrir } = cenario(ficha);
    abrir().alterar((r) => ({ ...r, nome: 'Novo' }));
    api.atualizar.mockRejectedValue(new ErroDaApi(409, 'A ficha mudou.'));
    const publicacao = new Publicacao(montagem, 'v', { ...ficha, versao: 3 });
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(api.atualizar.mock.calls[0][1].versaoBase).toBe(2);
    expect(publicacao.estado.falha).toBe('A ficha mudou.');
  });
});

describe('quem pode montar fichas', () => {
  it('só a conta que acompanha alunos', () => {
    const conta = (acompanharAlunos?: boolean) => ({ id: 'c', permissoes: { acompanharAlunos } }) as ContaAtual;
    const api = {} as ApiDePrescricoes;
    expect(montagemDeFichas(conta(), api, guarda())).toBeUndefined();
    expect(montagemDeFichas(conta(true), api, guarda())?.api).toBe(api);
  });
});
