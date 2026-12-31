import type { Avaliacao, ItemCompartilhado } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import { criarApiDeAvaliacoes } from '../../api/avaliacoes';
import { ErroDaApi } from '../../api/cliente';
import { BlocoAvaliacoes } from '../alunos/BlocoAvaliacoes';
import { mensagemDaFalha } from '../alunos/consulta';

import { FotosDaComparacao, type Lado, TabelaDaComparacao } from './Comparacao';
import { DEIXOU_DE_COMPARTILHAR, itemSumiu, lerConcedido } from './compartilhado';
import { FotoAberta } from './imagem';
import { alternarEscolha, escolhidos, impedimento, juntarRegistros, porAntiguidade, resumoDaAvaliacao } from './registros';
import { SelecaoDaLinha } from './selecao';
import { ListaDaLinhaDoTempo } from './LinhaDoTempo';

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const avaliacao = (id: string, data: string, publicada = true): Avaliacao =>
  ({ id, vinculoId: 'v', data, publicadaEm: publicada ? `${data}T12:00:00Z` : null, revisao: 1, pesoKg: 70.25 });
const item = (id: string, data: string | null, tipo: 'avaliacao' | 'foto' = 'avaliacao'): ItemCompartilhado =>
  ({ tipo, id, data, concedidoEm: '2026-11-15T12:00:00.000Z', revisao: data ? 2 : null, formato: null, tamanho: null });
const proprias = [avaliacao('r', '2026-12-10', false), avaliacao('p1', '2026-12-01'), avaliacao('p2', '2026-10-01')];
const itens = [item('s1', '2026-11-01'), item('f1', null, 'foto'), item('p2', '2026-10-01')];
const registros = juntarRegistros(proprias, itens);
const chaves = () => registros.map(({ chave }) => chave);

describe('linha do tempo', () => {
  it('uma lista só, da mais recente para a mais antiga, com a foto no dia do compartilhamento', () => {
    expect(chaves()).toEqual(['propria/r', 'propria/p1', 'foto/f1', 'avaliacao/s1', 'propria/p2', 'avaliacao/p2']);
    expect(registros.at(-1)).toMatchObject({ tambemSua: true });
  });

  it('uma página nova entra no lugar da data, sem repetir', () => {
    const depois = juntarRegistros(proprias, [...itens, item('s2', '2026-12-05'), item('s1', '2026-11-01')]);
    expect(depois.map(({ chave }) => chave).slice(0, 3)).toEqual(['propria/r', 'avaliacao/s2', 'propria/p1']);
    expect(depois).toHaveLength(registros.length + 1);
  });

  it('escolhe no máximo duas comparáveis e põe a mais antiga primeiro', () => {
    let escolha = alternarEscolha(alternarEscolha([], 'propria/p1'), 'avaliacao/s1');
    expect(alternarEscolha(escolha, 'propria/p2')).toEqual(escolha);
    const [a, b] = escolhidos(registros, escolha);
    expect(porAntiguidade(a, b).map(({ chave }) => chave)).toEqual(['avaliacao/s1', 'propria/p1']);
    expect(porAntiguidade(b, a)).toEqual(porAntiguidade(a, b));
    expect(escolhidos(registros, ['propria/r', 'foto/f1', 'avaliacao/sumiu'])).toEqual([]);
    escolha = alternarEscolha(escolha, 'propria/p1');
    expect(escolha).toEqual(['avaliacao/s1']);
  });

  it('resume o que a avaliação tem', () => {
    expect(resumoDaAvaliacao({ ...proprias[1], circunferencias: [{ nome: 'c', valorCm: 1 }], fotos: [] })).toBe('70,25 kg · 1 circunferência');
    expect(resumoDaAvaliacao({ ...proprias[1], pesoKg: undefined })).toBe('Sem medidas resumidas.');
  });

  const pronto = <T>(dados: T) => ({ dados, carregando: false, falha: null });
  const ver = (over: Partial<Parameters<typeof ListaDaLinhaDoTempo>[0]> = {}) => html(ListaDaLinhaDoTempo, {
    proprias: pronto(proprias), itens: pronto({ itens, proximoCursor: null }), escolha: [], onEscolher: nada,
    onTentarProprias: nada, onTentarItens: nada, onMais: nada, detalhe: () => null, ...over,
  });

  it('marca a origem e o rascunho, que não se compara', () => {
    const saida = ver();
    expect(saida).toContain('Registrada por você');
    expect(saida).toContain('Compartilhada pelo aluno');
    expect(saida).toContain('Avaliação de 10/12/2026 · Rascunho');
    expect(saida.match(/type="checkbox"/g)).toHaveLength(4);
    expect(saida).toContain('é a mesma avaliação que você registrou');
    expect(ver({ escolha: ['propria/p1', 'avaliacao/s1'] }).match(/type="checkbox" disabled=""/g)).toHaveLength(2);
  });

  it('paginação, fonte que falhou e vazio', () => {
    const mais = ver({ itens: pronto({ itens, proximoCursor: 'c' }) });
    expect(mais).toContain('Carregar mais');
    expect(mais).toContain('podem aparecer no meio da lista');
    const falhou = ver({ itens: { dados: null, carregando: false, falha: 'Sem acesso.' } });
    expect(falhou).toContain('a lista está incompleta');
    expect(falhou).toContain('Sem acesso.');
    expect(falhou).toContain('Avaliação de 01/12/2026');
    expect(ver({ proprias: pronto([]), itens: pronto({ itens: [], proximoCursor: null }) })).toContain('Nenhum registro');
  });

  it('o bloco carregando não tem botão', () => {
    expect(html(BlocoAvaliacoes, { api: {} as ApiDeAlunos, vinculoId: 'v' })).not.toContain('<button');
  });
});

describe('tabela e fotos da comparação', () => {
  const antes: Lado = { id: 's1', tipo: 'compartilhada', revisao: 2, dados: { data: '2026-11-01', pesoKg: 70 } };
  const depois: Lado = {
    id: 'p1', tipo: 'propria', revisao: 1,
    dados: { ...proprias[1], gordura: { percentual: 15, protocolo: 'jp3' }, fotos: [{ id: 'f', tipo: 'image/jpeg', tamanho: 1, pose: 'frente' }] },
  };

  it('é uma tabela com cabeçalhos, variação só com os dois lados', () => {
    const saida = html(TabelaDaComparacao, { antes, depois });
    expect(saida).toContain('<th scope="col">Antes: 01/11/2026 · Compartilhada pelo aluno · revisão 2</th>');
    expect(saida).toContain('<th scope="row">Peso</th><td>70 kg</td><td>70,25 kg</td><td>+0,25 kg</td>');
    expect(saida).toContain('<th scope="row">Gordura corporal</th><td>não compartilhado</td><td>15 %</td><td>—</td>');
    expect(saida).toContain('class="rolagem"');
  });

  it('fotos só depois do pedido', () => {
    const api = { abrirFoto: vi.fn(), abrirFotoCompartilhada: vi.fn() };
    const ver = (abertas: boolean) => html(FotosDaComparacao,
      { api, vinculoId: 'v', antes, depois, abertas, onAbrir: nada, onFechar: nada });
    expect(ver(false)).toContain('Ver fotos');
    expect(ver(false)).not.toContain('Frente');
    expect(ver(false)).toContain('não informam pose nem avaliação');
    expect(ver(true)).toContain('Ver Foto · Depois · Frente · 01/12/2026');
    expect(ver(true)).toContain('Antes: sem foto em 01/11/2026');
    expect(api.abrirFoto).not.toHaveBeenCalled();
  });
});

describe('leitura do que o aluno concedeu', () => {
  const pagina = (ids: string[], proximoCursor: string | null = null) => ({ itens: ids.map((id) => item(id, '2026-01-01')), proximoCursor });

  it('só é revogação quando a releitura funciona e o item não está em nenhuma página', async () => {
    const ler = async (cursor?: string) => (cursor ? pagina(['s2']) : pagina(['s1'], 'c'));
    expect(await itemSumiu(ler, 'avaliacao/s2')).toBe(false);
    expect(await itemSumiu(ler, 'avaliacao/s9')).toBe(true);
    expect(await itemSumiu(async () => { throw new ErroDaApi(404, 'Vínculo ativo não encontrado.'); }, 'avaliacao/s9')).toBe(false);
  });

  it('404 confirmado vira "deixou de compartilhar"; senão fica o motivo da API', async () => {
    const recusa = () => Promise.reject(new ErroDaApi(404, 'Vínculo ativo não encontrado.'));
    const revogacao = { conferir: vi.fn(async () => false), sucesso: vi.fn() };
    await expect(lerConcedido(recusa(), 'foto/f', revogacao)).rejects.toMatchObject({ message: 'Vínculo ativo não encontrado.' });
    revogacao.conferir.mockResolvedValue(true);
    await expect(lerConcedido(recusa(), 'foto/f', revogacao)).rejects.toMatchObject({ message: DEIXOU_DE_COMPARTILHAR });
    await expect(lerConcedido(Promise.reject(new ErroDaApi(429, 'espere')), 'foto/f', revogacao)).rejects.toMatchObject({ message: 'espere' });
    expect(revogacao.sucesso).not.toHaveBeenCalled();
    expect(mensagemDaFalha(new ErroDaApi(429, 'espere'))).toBe('espere');
  });

  it('o revogado sai só ele, deixa a escolha e o aviso some na próxima ação', async () => {
    const selecao = new SelecaoDaLinha(async (chave) => chave === 'avaliacao/s1');
    selecao.alternar([], 'avaliacao/s1');
    selecao.alternar(['avaliacao/s1'], 'propria/p1');
    expect(await selecao.conferir('foto/f1')).toBe(false);
    expect(await selecao.conferir('avaliacao/s1')).toBe(true);
    expect(selecao.estado).toEqual({ escolha: ['propria/p1'], revogados: ['avaliacao/s1'], aviso: true });
    selecao.sucesso();
    expect(selecao.estado.aviso).toBe(false);
    selecao.relida();
    expect(selecao.estado.revogados).toEqual([]);
  });

  it('baixa a foto concedida pela rota própria, na mesma fila, e pula a fechada antes da vez', async () => {
    const buscar = vi.fn(async (_url: string) => new Response('x'));
    const api = criarApiDeAvaliacoes('/api/v1', buscar);
    const fechada = new AbortController();
    const primeira = api.abrirFotoCompartilhada('v', 'f/1');
    const segunda = api.abrirFoto('v', 'a', 'f', fechada.signal);
    fechada.abort();
    await primeira;
    await expect(segunda).rejects.toThrow();
    expect(buscar.mock.calls.map(([url]) => url)).toEqual(['/api/v1/vinculos-acompanhamento/personal/v/compartilhamentos/itens/fotos/f%2F1']);
  });

  it('fechar a foto sinaliza a desistência', async () => {
    let sinal!: AbortSignal;
    const foto = new FotoAberta((desnecessaria) => { sinal = desnecessaria; return new Promise(() => {}); });
    void foto.abrir();
    foto.fechar();
    expect(sinal.aborted).toBe(true);
  });
});

describe('a mesma avaliação, o mesmo dia e a lista própria indisponível', () => {
  const de = (chave: string) => registros.find((registro) => registro.chave === chave)!;

  it('1: não forma par com a própria cópia compartilhada', () => {
    expect(impedimento(de('avaliacao/p2'), [de('propria/p2')])).toBe('mesma');
    expect(escolhidos(registros, ['propria/p2', 'avaliacao/p2']).map(({ chave }) => chave)).toEqual(['propria/p2']);
    const saida = html(ListaDaLinhaDoTempo, {
      proprias: { dados: proprias, carregando: false, falha: null }, itens: { dados: { itens, proximoCursor: null }, carregando: false, falha: null },
      escolha: ['propria/p2'], onEscolher: nada, onTentarProprias: nada, onTentarItens: nada, onMais: nada, detalhe: () => null,
    });
    expect(saida).toContain('não dá para compará-la com ela mesma');
    expect(saida.match(/type="checkbox" disabled=""/g)).toHaveLength(1);
  });

  it('6: no mesmo dia vale o inverso da lista, seja qual for o clique', () => {
    const doDia = juntarRegistros([avaliacao('x', '2026-10-01')], [item('y', '2026-10-01')]);
    const [sua, dele] = doDia;
    expect(porAntiguidade(sua, dele)).toEqual([dele, sua]);
    expect(porAntiguidade(dele, sua)).toEqual([dele, sua]);
    const lado = (id: string): Lado => ({ id, tipo: 'propria', revisao: 1, dados: { data: '2026-10-01', pesoKg: 1 } });
    expect(html(TabelaDaComparacao, { antes: lado('a'), depois: lado('b') })).toContain('mesmo dia');
  });

  it('9: medidas dos dois lados sem nenhuma em comum', () => {
    const lado = (dados: Lado['dados']): Lado => ({ id: 'a', tipo: 'propria', revisao: 1, dados });
    expect(html(TabelaDaComparacao, { antes: lado({ data: '2026-01-01', pesoKg: 70 }), depois: lado({ data: '2026-02-01', alturaCm: 170 }) }))
      .toContain('nenhuma em comum');
  });

  it('10: sem a lista própria, a compartilhada avisa', () => {
    const saida = html(ListaDaLinhaDoTempo, {
      proprias: { dados: null, carregando: false, falha: 'Sem acesso.' }, itens: { dados: { itens, proximoCursor: null }, carregando: false, falha: null },
      escolha: [], onEscolher: nada, onTentarProprias: nada, onTentarItens: nada, onMais: nada, detalhe: () => null,
    });
    expect(saida).toContain('pode ser uma que você mesmo registrou');
  });
});
