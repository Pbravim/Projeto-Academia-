import type { Avaliacao } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { iniciarFormulario, montarDados } from './avaliacaoFormulario';
import { compararAvaliacoes, fotosPorPose } from './comparacaoAvaliacoes';

const base: Avaliacao = { id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: '2026-11-01T10:00:00Z', revisao: 1 };
const composicao = { dobrasMm: { peito: 12, coxa: 18.5 }, sexo: 'masculino' as const, nascimento: '1990-05-17' };

describe('formulário da avaliação: dobras, sexo e nascimento', () => {
  it('avaliação sem composição não manda o campo (como antes)', () => {
    const campos = iniciarFormulario(base);
    expect(campos).toMatchObject({ sexo: '', nascimento: '', tinhaComposicao: false });
    expect(montarDados(campos)).toEqual({ data: '2026-11-01' });
  });

  it('abre a composição gravada e a devolve igual', () => {
    const campos = iniciarFormulario({ ...base, composicao });
    expect(campos.dobras).toMatchObject({ peito: '12', coxa: '18.5', triceps: '' });
    expect(campos).toMatchObject({ sexo: 'masculino', nascimento: '1990-05-17', tinhaComposicao: true });
    expect(montarDados(campos)?.composicao).toEqual(composicao);
  });

  it('aceita vírgula e manda só o que foi preenchido', () => {
    const campos = { ...iniciarFormulario(base), sexo: 'feminino' as const };
    campos.dobras = { ...campos.dobras, triceps: ' 14,5 ' };
    expect(montarDados(campos)?.composicao).toEqual({ dobrasMm: { triceps: 14.5 }, sexo: 'feminino' });
  });

  it('esvaziar a composição que existia manda vazio, para apagar', () => {
    const campos = iniciarFormulario({ ...base, composicao });
    const vazios = { ...campos, dobras: { ...campos.dobras, peito: '', coxa: '' }, sexo: '' as const, nascimento: '' };
    expect(montarDados(vazios)?.composicao).toEqual({});
  });

  it.each([['dobra acima de 150', { coxa: '151' }], ['dobra zero', { coxa: '0' }], ['dobra que não é número', { coxa: 'abc' }]])(
    '%s impede o envio', (_caso, dobra) => {
      const campos = iniciarFormulario(base);
      expect(montarDados({ ...campos, dobras: { ...campos.dobras, ...dobra } })).toBeUndefined();
    });

  it('nascimento depois da avaliação, ou a mais de 120 anos dela, impede o envio; no mesmo dia passa', () => {
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '2026-11-02' })).toBeUndefined();
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '1905-10-31' })).toBeUndefined();
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '1905-11-02' })?.composicao).toEqual({ nascimento: '1905-11-02' });
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '2026-11-01' })?.composicao).toEqual({ nascimento: '2026-11-01' });
  });

  it('nascimento que não é uma data impede o envio', () => {
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '17/05/1990' })).toBeUndefined();
    expect(montarDados({ ...iniciarFormulario(base), nascimento: '1990-02-31' })).toBeUndefined();
  });

  it('avaliação nova já vem com sexo e nascimento da anterior, sem as dobras', () => {
    const campos = iniciarFormulario(undefined, { ...base, composicao });
    expect(campos).toMatchObject({ sexo: 'masculino', nascimento: '1990-05-17', tinhaComposicao: false });
    expect(Object.values(campos.dobras).every((valor) => valor === '')).toBe(true);
    expect(montarDados(campos)?.composicao).toEqual({ sexo: 'masculino', nascimento: '1990-05-17' });
    // Sem anterior, a nova começa vazia.
    expect(iniciarFormulario()).toMatchObject({ sexo: '', nascimento: '' });
  });
});

describe('compararAvaliacoes', () => {
  const antes: Avaliacao = {
    ...base, pesoKg: 70, alturaCm: 175, gordura: { percentual: 18.2, protocolo: 'jp7' }, composicao: { dobrasMm: { peito: 12, coxa: 20 } },
    circunferencias: [{ nome: 'Cintura', valorCm: 82 }, { nome: 'Braço', valorCm: 34 }],
  };
  const depois: Avaliacao = {
    ...base, id: 'b', data: '2026-12-01', pesoKg: 72.35, gordura: { percentual: 16.1, protocolo: 'jp7' }, composicao: { dobrasMm: { peito: 10, abdomen: 22 } },
    circunferencias: [{ nome: ' cintura ', valorCm: 80 }, { nome: 'Coxa', valorCm: 58 }],
  };

  it('junta as medidas das duas, com a diferença só onde as duas têm valor', () => {
    expect(compararAvaliacoes(antes, depois)).toEqual([
      { chave: 'peso', medida: { tipo: 'peso' }, unidade: 'kg', antes: 70, depois: 72.35, diferenca: 2.35 },
      { chave: 'altura', medida: { tipo: 'altura' }, unidade: 'cm', antes: 175 },
      { chave: 'gordura', medida: { tipo: 'gordura' }, unidade: '%', antes: 18.2, depois: 16.1, diferenca: -2.1 },
      { chave: 'dobra:peito', medida: { tipo: 'dobra', dobra: 'peito' }, unidade: 'mm', antes: 12, depois: 10, diferenca: -2 },
      { chave: 'dobra:abdomen', medida: { tipo: 'dobra', dobra: 'abdomen' }, unidade: 'mm', depois: 22 },
      { chave: 'dobra:coxa', medida: { tipo: 'dobra', dobra: 'coxa' }, unidade: 'mm', antes: 20 },
      { chave: 'circunferencia:cintura', medida: { tipo: 'circunferencia', nome: 'Cintura' }, unidade: 'cm', antes: 82, depois: 80, diferenca: -2 },
      { chave: 'circunferencia:braço', medida: { tipo: 'circunferencia', nome: 'Braço' }, unidade: 'cm', antes: 34 },
      { chave: 'circunferencia:coxa', medida: { tipo: 'circunferencia', nome: 'Coxa' }, unidade: 'cm', depois: 58 },
    ]);
  });

  it('sem nenhuma medida não há linhas', () => {
    expect(compararAvaliacoes(base, { ...base, id: 'b' })).toEqual([]);
  });

  it('fotos: a primeira de cada pose em cada avaliação; fotos sem pose ficam de fora', () => {
    const foto = (id: string, pose?: 'frente' | 'costas' | 'ladoDireito' | 'ladoEsquerdo') => ({ id, tipo: 'image/jpeg' as const, tamanho: 1, ...(pose ? { pose } : {}) });
    const a = { ...base, fotos: [foto('a0'), foto('a1', 'frente'), foto('a2', 'frente'), foto('a3', 'costas')] };
    const b = { ...base, id: 'b', fotos: [foto('b1', 'frente'), foto('b2', 'ladoEsquerdo')] };
    expect(fotosPorPose(a, b)).toEqual([
      { pose: 'frente', antes: foto('a1', 'frente'), depois: foto('b1', 'frente') },
      { pose: 'costas', antes: foto('a3', 'costas'), depois: undefined },
      { pose: 'ladoEsquerdo', antes: undefined, depois: foto('b2', 'ladoEsquerdo') },
    ]);
    expect(fotosPorPose(base, base)).toEqual([]);
  });
});
