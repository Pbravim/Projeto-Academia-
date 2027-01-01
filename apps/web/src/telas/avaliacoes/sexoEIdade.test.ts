import type { Avaliacao, AvaliacaoCompartilhada, ItemCompartilhado } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { AvaliacoesRegistradas, DetalheCompartilhado } from '../alunos/BlocoAvaliacoes';

import { AvaliacaoAberta, linhasDaPessoa } from './AvaliacaoAberta';
import { ListaDaLinhaDoTempo } from './LinhaDoTempo';

// Sem DOM os efeitos não rodam: a consulta entrega na hora o que a API falsa devolve.
vi.mock('../alunos/consulta', async (original) => ({
  ...(await original<typeof import('../alunos/consulta')>()),
  useConsulta: (ler: () => unknown) => ({ estado: { dados: ler(), carregando: false, falha: null }, carregar: vi.fn(), mais: vi.fn() }),
}));

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const composicao = { sexo: 'feminino', nascimento: '1990-05-17' } as const;
const SEXO = '<dt>Sexo</dt><dd>Feminino</dd>';
const NASCIMENTO = '<dt>Data de nascimento</dt><dd>17/05/1990 · 35 anos na data da avaliação</dd>';
const compartilhada: AvaliacaoCompartilhada = {
  id: 's', data: '2026-05-16', revisao: 1, publicadaEm: '2026-05-16T12:00:00Z', gordura: { percentual: 22, protocolo: 'jp3' }, composicao,
};
const detalhe = (avaliacao: AvaliacaoCompartilhada) => html(DetalheCompartilhado, {
  api: { avaliacaoCompartilhada: () => avaliacao } as unknown as ApiDeAlunos, vinculoId: 'v', avaliacaoId: 's',
});

describe('sexo e idade na avaliação', () => {
  it('a idade é a do dia da avaliação: muda no aniversário, e sem idade plausível fica só a data', () => {
    const nascimento = (data: string) => linhasDaPessoa({ data, composicao: { nascimento: '1990-05-17' } })[0].valor;
    expect(nascimento('2026-05-16')).toBe('17/05/1990 · 35 anos na data da avaliação');
    expect(nascimento('2026-05-17')).toBe('17/05/1990 · 36 anos na data da avaliação');
    expect(nascimento('1991-05-17')).toBe('17/05/1990 · 1 ano na data da avaliação');
    expect(nascimento('1989-01-01')).toBe('17/05/1990');
    expect(linhasDaPessoa({ data: '2026-05-16' })).toEqual([]);
  });

  it('o detalhe da compartilhada mostra os dois, depois do protocolo', () => {
    const saida = detalhe(compartilhada);
    expect(saida).toContain(SEXO + '</div><div>' + NASCIMENTO);
    expect(saida.indexOf(SEXO)).toBeGreaterThan(saida.indexOf('22 % · 3 dobras'));
  });

  it('só com sexo não diz que falta medida; sem os dois, nada é dito', () => {
    const soSexo = detalhe({ ...compartilhada, gordura: undefined, composicao: { sexo: 'feminino' } });
    expect(soSexo).toContain(SEXO);
    expect(soSexo).not.toContain('Nenhuma medida');
    expect(soSexo).not.toContain('nascimento');
    expect(detalhe({ ...compartilhada, composicao: undefined })).not.toMatch(/Sexo|nascimento/);
  });

  it('a avaliação do próprio personal usa o mesmo formato, e só quando aberta', () => {
    const propria: Avaliacao = { ...compartilhada, vinculoId: 'v' };
    const aberta = html(AvaliacaoAberta, { api: {} as ApiDeAvaliacoes, avaliacao: propria, onSair: nada });
    expect(aberta).toContain(SEXO + '</div><div>' + NASCIMENTO);
    expect(html(AvaliacoesRegistradas, { estado: { dados: [propria], carregando: false, falha: null }, onTentar: nada })).not.toMatch(/Sexo|nascimento/);
  });

  it('a lista de itens compartilhados não mostra nenhum dos dois', () => {
    const item: ItemCompartilhado = {
      tipo: 'avaliacao', id: 's', concedidoEm: '2026-12-20T12:00:00.000Z', data: '2026-05-16', revisao: 1, formato: null, tamanho: null,
    };
    const saida = html(ListaDaLinhaDoTempo, {
      proprias: { dados: [], carregando: false, falha: null },
      itens: { dados: { itens: [item], proximoCursor: null }, carregando: false, falha: null },
      escolha: [], onEscolher: nada, onTentarProprias: nada, onTentarItens: nada, onMais: nada, detalhe: () => null,
    });
    expect(saida).toContain('Avaliação de 16/05/2026');
    expect(saida).not.toMatch(/Sexo|nascimento|anos/);
  });
});
