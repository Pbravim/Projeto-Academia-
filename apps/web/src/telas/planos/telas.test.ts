import type { PlanoPrescritoRecebido, PrescricaoRecebida, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDePrescricoes } from '../../api/prescricoes';
import { type AcoesDePlano, PlanosPublicados } from '../alunos/BlocoPlano';
import type { EstadoDaConsulta } from '../alunos/consulta';
import { ResumoDoAluno } from '../alunos/ResumoDoAluno';
import { Rascunhos } from '../fichas/rascunhos';

import { FormularioDoPlano } from './EditorDoPlano';
import { adicionarBloco, alterarBloco, escolherFicha, planoVazio, rascunhoDoPlano, removerBloco } from './rascunho';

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
  const ver = (
    consulta: EstadoDaConsulta<PrescricaoRecebida[]>, publicado?: PlanoPrescritoRecebido, fase: 'editando' | 'confirmando' = 'editando',
    rascunho = plano,
  ) =>
    html(FormularioDoPlano, {
      estado: { rascunho, fase, falha: null, guardado: 'guardado' }, consulta, publicado,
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
  });

  const bloco = (nome: string) => ({ nome, objetivo: 'livre', semanas: 4, regra: 'livre', dias: [] });
  const publicado = { nome: 'C', versao: 2, blocos: [bloco('Base'), bloco('Força')] } as unknown as PlanoPrescritoRecebido;

  it('a confirmação diz que o aluno escolhe aplicar e destaca os blocos mexidos', () => {
    const igual = ver(pronto([]), publicado, 'confirmando', rascunhoDoPlano(publicado));
    expect(igual).toContain('O aluno escolhe quando aplicar');
    expect(igual).toContain('contadas da data em que ele começou');
    expect(igual).not.toContain('Atenção');
    const mexido = ver(pronto([]), publicado, 'confirmando', removerBloco(rascunhoDoPlano(publicado), 'b1'));
    expect(mexido).toContain('Atenção');
    expect(mexido).toContain('Bloco 1 (Base): removido.');
    expect(ver(pronto([]), { ...publicado, versao: 3 }, 'editando', rascunhoDoPlano(publicado))).toContain('começou na versão 2');
  });

  it('avisa, sem bloquear, o plano só com descanso', () => {
    const saida = ver(pronto([]), undefined, 'editando', { ...planoVazio(), nome: 'C' });
    expect(saida).toContain('vai sem nenhuma ficha');
    expect(saida).toContain('<button type="button">Publicar plano');
    expect(ver(pronto([ficha('velha')]))).not.toContain('vai sem nenhuma ficha');
  });

  it('duração inválida não vira "sem fim" e marca o campo', () => {
    const saida = ver(pronto([]), undefined, 'editando', alterarBloco({ ...planoVazio(), nome: '' }, 'b1', { semanas: '99', nome: '' }));
    expect(saida).not.toContain('Sem fim definido');
    expect(saida).toContain('Total indisponível');
    for (const campo of ['plano-nome', 'plano-b1-nome', 'plano-b1-semanas']) {
      expect(saida).toMatch(new RegExp(`id="${campo}"[^>]*aria-invalid="true"[^>]*aria-describedby="${campo}-erro"`));
      expect(saida).toContain(`id="${campo}-erro"`);
    }
  });

  it('carregando, falha e sem ficha nenhuma', () => {
    expect(ver({ dados: null, carregando: true, falha: null })).toContain('Aguarde a lista de fichas do aluno.');
    expect(ver({ dados: null, carregando: false, falha: 'Sem acesso.' })).toContain('Tentar novamente');
    expect(ver(pronto([]))).toContain('Publique uma ficha antes');
  });
});

describe('vínculo em modo de consulta', () => {
  it('o aviso fala de ficha e de plano', () => {
    const vinculo = { id: 'v', estado: 'ativo', emConsulta: true, iniciadoEm: '2026-10-02T12:00:00.000Z' } as RegistroVinculoAcompanhamento;
    const montagem = {
      api: {} as ApiDePrescricoes,
      rascunhos: new Rascunhos({ getItem: () => null, setItem: nada, removeItem: nada, length: 0, key: () => null }, 'c'),
    };
    expect(html(ResumoDoAluno, { api: {} as ApiDeAlunos, vinculo, onVoltar: nada, montagem })).toContain('não recebe ficha nem plano novo');
  });
});
