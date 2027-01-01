import type { PlanoPrescritoRecebido, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { EstadoDaConsulta } from './consulta';
import { ListaDeAlunos } from './ListaDeAlunos';
import { LinhaDoPlano } from './PlanoDoAluno';

const vinculo = (over: Partial<RegistroVinculoAcompanhamento>): RegistroVinculoAcompanhamento => ({
  id: 'v1', papel: 'personal', nome: 'Ana', estado: 'ativo', iniciadoEm: '2026-10-02T12:00:00.000Z',
  encerradoEm: null, encerradoPor: null, ...over,
});
const pronto = <T>(dados: T): EstadoDaConsulta<T> => ({ dados, carregando: false, falha: null });
const lista = (estado: EstadoDaConsulta<RegistroVinculoAcompanhamento[]>) => renderToStaticMarkup(createElement(ListaDeAlunos, {
  estado, onAtualizar: () => {}, onAbrir: () => {}, plano: (id: string) => `plano-de-${id}`,
}));

describe('lista de alunos', () => {
  it('separa os ativos, com plano e início, dos encerrados numa seção recolhida', () => {
    const html = lista(pronto([
      vinculo({ emConsulta: true }),
      vinculo({ id: 'v2', nome: 'Bruno', estado: 'encerrado', encerradoEm: '2026-11-03T12:00:00.000Z', encerradoPor: 'aluno' }),
    ]));
    const [ativos, encerrados] = html.split('<details');
    expect(ativos).toContain('Ana');
    expect(ativos).toContain('Início · 02/10/2026');
    expect(ativos).toContain('plano-de-v1');
    expect(ativos).toContain('modo de consulta');
    expect(ativos).not.toContain('Bruno');
    expect(encerrados).toContain('Vínculos encerrados (1)');
    expect(encerrados).toContain('Encerramento · 03/11/2026');
    expect(encerrados).toContain('Encerrado pelo aluno');
    expect(html).not.toContain('plano-de-v2');
    expect(html).not.toContain('open=""');
  });

  it('vazio, carregando e falha com nova tentativa', () => {
    expect(lista(pronto([]))).toContain('Nenhum vínculo ativo.');
    expect(lista({ dados: null, carregando: true, falha: null })).toContain('Carregando…');
    const falha = lista({ dados: null, carregando: false, falha: 'Sem resposta.' });
    expect(falha).toContain('role="alert"');
    expect(falha).toContain('Tentar novamente');
  });

  it('plano em uso: o mais recente, nenhum, consultando e falha', () => {
    const plano = (estado: EstadoDaConsulta<PlanoPrescritoRecebido[]>) =>
      renderToStaticMarkup(createElement(LinhaDoPlano, { estado, onTentar: () => {} }));
    const publicado = (nome: string) => ({ nome, versao: 2 }) as PlanoPrescritoRecebido;
    expect(plano(pronto([publicado('Força'), publicado('Antigo')]))).toContain('Plano publicado: Força (versão 2)');
    expect(plano(pronto<PlanoPrescritoRecebido[]>([]))).toContain('Nenhum plano publicado.');
    expect(plano({ dados: null, carregando: true, falha: null })).toContain('Consultando o plano…');
    expect(plano({ dados: null, carregando: false, falha: 'x' })).toContain('Tentar novamente');
  });
});
