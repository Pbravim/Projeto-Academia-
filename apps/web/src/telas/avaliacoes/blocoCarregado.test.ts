import type { Avaliacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import { criarApiDeAlunos } from '../../api/alunos';
import { criarApiDeAvaliacoes } from '../../api/avaliacoes';
import { BlocoAvaliacoes, DetalheCompartilhado } from '../alunos/BlocoAvaliacoes';

import { SecaoDaComparacao } from './Comparacao';
import { leitorDaAvaliacao, ListaDeFotos } from './Fotos';

// Sem DOM os efeitos não rodam: a consulta entrega na hora o que a API falsa devolve.
vi.mock('../alunos/consulta', async (original) => ({
  ...(await original<typeof import('../alunos/consulta')>()),
  useConsulta: (ler: () => unknown) => ({ estado: { dados: ler(), carregando: false, falha: null }, carregar: vi.fn(), mais: vi.fn() }),
}));

function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const nada = () => {};
const publicada: Avaliacao = { id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: '2026-11-01T10:00:00Z', revisao: 1, pesoKg: 70 };
const api = {
  avaliacoes: () => [publicada, { ...publicada, id: 'r', publicadaEm: null }],
  itensCompartilhados: () => ({
    itens: [{ tipo: 'avaliacao', id: 's', data: '2026-10-01', concedidoEm: '2026-11-02T12:00:00.000Z', revisao: 1, formato: null, tamanho: null }],
    proximoCursor: null,
  }),
  avaliacaoCompartilhada: () => ({ id: 's', data: '2026-10-01', revisao: 1, publicadaEm: '', pesoKg: 68, objetivos: 'texto livre' }),
} as unknown as ApiDeAlunos;
const acoes = (podeEscrever: boolean) => ({ podeEscrever, onNova: nada, onAbrir: nada, onContinuar: nada, onCorrigir: nada });
const bloco = (podeEscrever: boolean) => html(BlocoAvaliacoes, { api, vinculoId: 'v' as RegistroVinculoAcompanhamento['id'], acoes: acoes(podeEscrever) });

describe('bloco de avaliações carregado (5)', () => {
  it('vínculo ativo: nova, continuar e corrigir, com as duas origens na mesma lista', () => {
    const saida = bloco(true);
    for (const texto of ['>Nova avaliação<', 'Continuar rascunho', '>Corrigir<', '70 kg', 'Compartilhada pelo aluno', 'Registrada por você']) {
      expect(saida).toContain(texto);
    }
  });

  it('modo de consulta: nenhuma entrada de escrita', () => {
    const saida = bloco(false);
    expect(saida).toContain('modo de consulta');
    expect(saida).toContain('>Abrir<');
    for (const texto of ['>Nova avaliação<', 'Continuar rascunho', '>Corrigir<']) expect(saida).not.toContain(texto);
  });

  it('detalhe da compartilhada mostra só números', () => {
    const saida = html(DetalheCompartilhado, { api, vinculoId: 'v', avaliacaoId: 's' });
    expect(saida).toContain('68 kg');
    expect(saida).not.toContain('texto livre');
  });
});

describe('fotos, prazos e foco', () => {
  it('2: a lista de fotos repassa a desistência até a API', () => {
    const abrirFoto = vi.fn(async () => new Blob());
    const lista = ListaDeFotos({
      fotos: [{ id: 'f', tipo: 'image/jpeg', tamanho: 1 }], ler: leitorDaAvaliacao({ abrirFoto }, 'v', 'a'),
    });
    const sinal = new AbortController().signal;
    const [foto] = (lista.props as { children: { props: { ler: (s: AbortSignal) => unknown } }[] }).children;
    void foto.props.ler(sinal);
    expect(abrirFoto).toHaveBeenCalledWith('v', 'a', 'f', sinal);
  });

  it('11: fechar interrompe o download em andamento', async () => {
    const buscar = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_ok, falha) => {
      init?.signal?.addEventListener('abort', () => falha(new DOMException('x', 'AbortError')));
    }));
    const fechada = new AbortController();
    const pedido = criarApiDeAvaliacoes('/api/v1', buscar).abrirFoto('v', 'a', 'f', fechada.signal);
    await vi.waitFor(() => expect(buscar).toHaveBeenCalled());
    fechada.abort();
    await expect(pedido).rejects.toMatchObject({ status: 0 });
  });

  it('12: as leituras da linha do tempo têm prazo', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    const alunos = criarApiDeAlunos('/api/v1', buscar);
    await alunos.avaliacoes('v');
    await alunos.itensCompartilhados('v');
    await alunos.avaliacaoCompartilhada('v', 'a');
    for (const [, init] of buscar.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('13: a comparação é uma região que recebe o foco', () => {
    const saida = html(SecaoDaComparacao, { onFechar: nada, children: 'x' });
    expect(saida).toContain('tabindex="-1" aria-labelledby="titulo-comparacao"');
  });
});
