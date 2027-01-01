import type { AtualizarPrescricao, PrescricaoRecebida, PublicarPrescricao } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDePrescricoes } from '../../api/prescricoes';
import { FichasPublicadas } from '../alunos/BlocoPlano';
import { periodoDaFicha } from '../alunos/formato';

import { errosDoRascunho, montarConteudo } from './conteudo';
import { lerDataDaFicha } from './dados';
import { EditorDeFicha } from './EditorDeFicha';
import { Publicacao } from './publicacao';
import { adicionar, type Rascunho, rascunhoDaFicha, rascunhoVazio } from './rascunho';
import { Rascunhos } from './rascunhos';

const nada = () => {};
const html = <P extends object>(componente: FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(componente, props));
const completos = { objetivo: 'Ganhar força', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };
const ficha: PrescricaoRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 3,
  publicadaEm: '2026-12-10T12:00:00.000Z', exercicios: [{ id: 'e', nome: 'Supino', tipo: 'reps_load' }], ...completos,
};
const com = (campos: Partial<Rascunho>): Rascunho =>
  ({ ...adicionar({ ...rascunhoVazio(), nome: 'A' }, { id: 'e', nome: 'Supino', tipo: 'reps_load' }), ...campos });

function navegador() {
  const itens = new Map<string, string>();
  return {
    get length() { return itens.size; }, key: (i: number) => [...itens.keys()][i] ?? null, getItem: (k: string) => itens.get(k) ?? null,
    setItem: (k: string, v: string) => { itens.set(k, v); }, removeItem: (k: string) => { itens.delete(k); },
  };
}

describe('objetivo e período no corpo publicado', () => {
  it('vão aparados; o que a pessoa não tocou não vai, e o que ela apagou vai como null', () => {
    expect(montarConteudo(com({ ...completos, objetivo: '  Ganhar força ' }))).toMatchObject(completos);
    expect(Object.keys(montarConteudo(com({})))).toEqual(['nome', 'exercicioIds']);
    expect(montarConteudo(com({ objetivo: ' ', vigenciaFim: '' }))).toEqual({ nome: 'A', exercicioIds: ['e'], objetivo: null, vigenciaFim: null });
  });

  it('a ficha publicada volta ao editor com os mesmos valores', () => {
    expect(montarConteudo(rascunhoDaFicha(ficha))).toMatchObject(completos);
  });

  it('aponta objetivo longo, data incompleta ou fora do calendário e fim antes do início', () => {
    expect(errosDoRascunho(com(completos))).toEqual([]);
    expect(errosDoRascunho(com({ vigenciaInicio: '2027-02-01', vigenciaFim: '2027-02-01' }))).toEqual([]);
    expect(errosDoRascunho(com({ objetivo: 'a'.repeat(301) }))).toEqual(['O objetivo da ficha tem no máximo 300 caracteres.']);
    expect(errosDoRascunho(com({ vigenciaInicio: lerDataDaFicha({ value: '', validity: { badInput: true } }) })))
      .toEqual(['Início do período: preencha dia, mês e ano, ou apague o campo.']);
    expect(errosDoRascunho(com({ vigenciaFim: '0020-01-05' }))).toEqual(['Fim do período: preencha dia, mês e ano, ou apague o campo.']);
    expect(errosDoRascunho(com({ vigenciaInicio: '2027-02-02', vigenciaFim: '2027-02-01' })))
      .toEqual(['O fim do período não pode ser antes do início.']);
  });
});

it('o rascunho guardado no navegador preserva os campos e publica com eles', async () => {
  const guarda = navegador();
  const publicar = vi.fn(async (_dados: PublicarPrescricao) => ficha);
  const atualizar = vi.fn(async (_id: string, _dados: AtualizarPrescricao) => ficha);
  const montagem = { api: { publicar, atualizar } as unknown as ApiDePrescricoes, rascunhos: new Rascunhos(guarda, 'c') };
  new Publicacao(montagem, 'v').alterar(() => com(completos));
  const retomada = new Publicacao(montagem, 'v');
  expect(retomada.estado.rascunho).toMatchObject(completos);
  await retomada.publicar();
  expect(publicar.mock.calls[0][0]).toMatchObject(completos);

  const edicao = new Publicacao(montagem, 'v', ficha);
  edicao.alterar((atual) => ({ ...atual, vigenciaFim: '' }));
  await edicao.publicar();
  await edicao.confirmar();
  expect(atualizar.mock.calls[0][1]).toMatchObject({ objetivo: 'Ganhar força', vigenciaInicio: '2027-01-05', vigenciaFim: null, versaoBase: 3 });
});

describe('na tela', () => {
  it('o editor mostra os campos opcionais com rótulo e os valores publicados', () => {
    const montagem = { api: {} as ApiDePrescricoes, rascunhos: new Rascunhos(navegador(), 'c') };
    const saida = html(EditorDeFicha, { montagem, vinculoId: 'v', aluno: 'Ana', ficha, onSair: nada });
    expect(saida).toMatch(/<label for="ficha-objetivo">Para que serve \(opcional\)<\/label>/);
    expect(saida).toMatch(/<textarea id="ficha-objetivo"[^>]*maxLength="300"[^>]*>Ganhar força<\/textarea>/);
    expect(saida).toMatch(/<label for="ficha-vigenciaInicio">Início \(opcional\)<\/label><input[^>]*type="date"[^>]*value="2027-01-05"/);
    expect(saida).toMatch(/<label for="ficha-vigenciaFim">Fim \(opcional\)<\/label><input[^>]*type="date"[^>]*value="2027-02-01"/);
  });

  it('a lista do aluno mostra objetivo e período só quando existem', () => {
    const lista = (item: PrescricaoRecebida) => html(FichasPublicadas, { estado: { dados: [item], carregando: false, falha: null }, onTentar: nada });
    expect(lista(ficha)).toContain('Ganhar força');
    expect(lista(ficha)).toContain('De 05/01/2027 a 01/02/2027');
    const { objetivo: _o, vigenciaInicio: _i, vigenciaFim: _f, ...sem } = ficha;
    expect(lista(sem)).not.toContain('Para que serve');
    expect(periodoDaFicha({})).toBe('');
    expect(periodoDaFicha({ vigenciaInicio: '2027-01-05' })).toBe('A partir de 05/01/2027');
    expect(periodoDaFicha({ vigenciaFim: '2027-02-01' })).toBe('Até 01/02/2027');
  });
});
