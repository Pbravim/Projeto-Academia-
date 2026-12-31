import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../api/alunos';
import type { ContaAtual } from '../api/cliente';
import { areasDoPainel, Painel } from '../telas/Painel';

import { temAcessoAoPainel } from './sessao';

const conta = (permissoes: Partial<ContaAtual['permissoes']> = {}): ContaAtual => ({
  id: 'u1', email: 'p@x.com', name: 'Paula', papel: 'usuario',
  permissoes: { revisarCadastros: false, administrarPiloto: false, ...permissoes },
});

describe('acesso do personal', () => {
  it('entra quem pode acompanhar alunos; conta comum continua fora', () => {
    expect(temAcessoAoPainel(conta({ acompanharAlunos: true }))).toBe(true);
    expect(temAcessoAoPainel(conta())).toBe(false);
  });

  it('a área Alunos só existe para quem acompanha alunos, ao lado das outras', () => {
    expect(areasDoPainel(conta()).map((a) => a.tela)).toEqual(['cadastros', 'piloto']);
    expect(areasDoPainel(conta({ acompanharAlunos: true, revisarCadastros: true })).map((a) => [a.tela, a.liberada]))
      .toEqual([['cadastros', true], ['piloto', false], ['alunos', true]]);
  });

  it('o personal se vê como Personal e pode abrir a área', () => {
    const alunos = { vinculos: vi.fn() } as unknown as ApiDeAlunos;
    const html = renderToStaticMarkup(createElement(Painel, { conta: conta({ acompanharAlunos: true }), onSair: () => {}, alunos }));
    expect(html).toContain('>Personal</span>');
    expect(html).toContain('<h2>Alunos</h2>');
    expect(html).toContain('>Abrir</button>');
  });
});
