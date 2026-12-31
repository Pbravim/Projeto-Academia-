import type { PaginaSessoesCompartilhadas } from '@academia/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { criarApiDeAlunos } from '../../api/alunos';

import { ConteudoSessoes } from './BlocoSessoes';
import { juntarSessoes } from './formato';

const sessao = (id: string) => ({ id, concluidaEm: '2026-12-10T12:00:00.000Z', nomeFicha: 'A', exercicios: [], registros: [] });
const pagina = (over: Partial<PaginaSessoesCompartilhadas>): PaginaSessoesCompartilhadas =>
  ({ autorizado: true, periodo: null, retorno: null, sessoes: [], proximoCursor: null, ...over });

describe('sessões recentes, uma página por vez', () => {
  it('pede ao servidor as mais novas primeiro e continua pelo cursor', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(pagina({})), { status: 200 }));
    const api = criarApiDeAlunos('/api/v1', buscar);
    await api.sessoesRecentes('v1');
    await api.sessoesRecentes('v1', 'a+b=');
    expect(buscar.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/sessoes?ordem=recentes',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/sessoes?ordem=recentes&cursor=a%2Bb%3D',
    ]);
  });

  it('a página seguinte entra depois das já lidas, sem repetir sessão', async () => {
    const ler = vi.fn(async () => pagina({ sessoes: [sessao('b'), sessao('c')], proximoCursor: 'c2' }));
    const junta = await juntarSessoes(pagina({ sessoes: [sessao('a'), sessao('b')], proximoCursor: 'c1' }), ler);
    expect(ler).toHaveBeenCalledWith('c1');
    expect(junta.sessoes.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(junta.proximoCursor).toBe('c2');
  });

  it('sem próxima página, nada é pedido; autorização revogada no meio tira as sessões da tela', async () => {
    const ler = vi.fn(async () => pagina({ autorizado: false }));
    const atual = pagina({ sessoes: [sessao('a')] });
    expect(await juntarSessoes(atual, ler)).toBe(atual);
    expect(ler).not.toHaveBeenCalled();
    expect(await juntarSessoes(pagina({ sessoes: [sessao('a')], proximoCursor: 'c1' }), ler)).toMatchObject({ autorizado: false, sessoes: [] });
  });

  it('"Carregar mais" aparece quando o servidor ainda tem páginas, mesmo com tudo o que foi lido na tela', () => {
    const ver = (dados: PaginaSessoesCompartilhadas) => renderToStaticMarkup(createElement(ConteudoSessoes, {
      estado: { dados, carregando: false, falha: null }, visiveis: 10, onTentar: () => {}, onMais: () => {},
    }));
    expect(ver(pagina({ sessoes: [sessao('a')], proximoCursor: 'c1' }))).toContain('Carregar mais');
    expect(ver(pagina({ sessoes: [sessao('a')] }))).not.toContain('Carregar mais');
  });
});
