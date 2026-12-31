import type { PrescricaoRecebida } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type AcoesDePlano, PlanosPublicados } from '../alunos/BlocoPlano';
import type { EstadoDaConsulta } from '../alunos/consulta';

import { FormularioDoPlano } from './EditorDoPlano';
import { adicionarBloco, escolherFicha, planoVazio } from './rascunho';

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const pronto = <T>(dados: T): EstadoDaConsulta<T> => ({ dados, carregando: false, falha: null });
const ficha = (id: string, over: Partial<PrescricaoRecebida> = {}) => ({ id, nome: `Treino ${id}`, ...over }) as PrescricaoRecebida;
const acoes = (temRascunho = false): AcoesDePlano => ({ onNovo: nada, onEditar: nada, temRascunho: () => temRascunho });
const lista = (fichas: PrescricaoRecebida[], rascunho = false) => html(PlanosPublicados, {
  estado: pronto([]), onTentar: nada, acoes: acoes(rascunho), fichas: pronto(fichas),
});

describe('entrada para montar planos', () => {
  it('sem ficha disponível, orienta a publicar uma antes', () => {
    for (const fichas of [[], [ficha('a', { arquivada: true }), ficha('b', { retiradaEm: 'x' })]]) {
      const saida = lista(fichas);
      expect(saida).toContain('Publique pelo menos uma ficha');
      expect(saida).not.toContain('Novo plano');
    }
    expect(lista([ficha('a')])).toContain('Novo plano');
    expect(lista([], true)).toContain('Continuar rascunho do plano');
  });

  it('só de leitura sem as ações', () => {
    const saida = html(PlanosPublicados, { estado: pronto([]), onTentar: nada });
    expect(saida).not.toContain('<button');
  });
});

describe('formulário do plano', () => {
  const plano = escolherFicha(adicionarBloco({ ...planoVazio(), nome: 'Ciclo' }), 'b1', 'seg', 'velha');
  const ver = (consulta: EstadoDaConsulta<PrescricaoRecebida[]>, versaoPublicada?: number, fase: 'editando' | 'confirmando' = 'editando') =>
    html(FormularioDoPlano, {
      estado: { rascunho: plano, fase, falha: null, guardado: 'guardado' }, consulta, versaoPublicada,
      onTentar: nada, onAlterar: nada, onPublicar: nada, onConfirmar: nada, onCancelar: nada,
    });

  it('marca a ficha indisponível, diz onde está e bloqueia a publicação', () => {
    const saida = ver(pronto([ficha('velha', { retiradaEm: 'x' }), ficha('nova')]));
    expect(saida).toContain('Treino velha (indisponível)');
    expect(saida).toContain('Bloco 1, Seg: a ficha escolhida não está mais disponível.');
    expect(saida).toContain('aria-label="Bloco 2, Dom"');
    expect(saida).toContain('aria-label="Mover o Bloco 2 para cima"');
    expect(saida).toContain('8 semanas no total');
    expect(saida).toMatch(/<button type="button" disabled="">Publicar plano/);
  });

  it('com as fichas em ordem, libera; avisa antes de publicar por cima', () => {
    const em = pronto([ficha('velha')]);
    expect(ver(em)).toContain('<button type="button">Publicar plano');
    expect(ver(em, 2, 'confirmando')).toContain('passa por cima da versão 2');
  });

  it('carregando, falha e sem ficha nenhuma', () => {
    expect(ver({ dados: null, carregando: true, falha: null })).toContain('Aguarde a lista de fichas do aluno.');
    expect(ver({ dados: null, carregando: false, falha: 'Sem acesso.' })).toContain('Tentar novamente');
    expect(ver(pronto([]))).toContain('Publique uma ficha antes');
  });
});
