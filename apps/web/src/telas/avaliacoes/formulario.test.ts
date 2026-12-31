// Os casos de composição são os de `apps/mobile/src/ui/avaliacoes/comparacaoAvaliacoes.test.ts`.
import type { Avaliacao } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { assinatura, errosDoFormulario, hoje, iniciarFormulario, montarDados } from './formulario';

const base: Avaliacao = { id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: '2026-11-01T10:00:00Z', revisao: 1 };
const composicao = { dobrasMm: { peito: 12, coxa: 18.5 }, sexo: 'masculino' as const, nascimento: '1990-05-17' };

describe('formulário da avaliação: dobras, sexo e nascimento', () => {
  it('avaliação sem composição não manda o campo', () => {
    const campos = iniciarFormulario(base);
    expect(campos).toMatchObject({ sexo: '', nascimento: '', tinhaComposicao: false });
    expect(montarDados(campos)).toEqual({ data: '2026-11-01' });
  });

  it('abre a composição gravada, com vírgula, e a devolve igual', () => {
    const campos = iniciarFormulario({ ...base, composicao });
    expect(campos.dobras).toMatchObject({ peito: '12', coxa: '18,5', triceps: '' });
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

  it.each(['151', '0', 'abc'])('dobra %s impede o envio e aponta o campo', (coxa) => {
    const campos = iniciarFormulario(base);
    const ruins = { ...campos, dobras: { ...campos.dobras, coxa } };
    expect(montarDados(ruins)).toBeUndefined();
    expect(errosDoFormulario(ruins).map((erro) => erro.campo)).toEqual(['dobra-coxa']);
  });

  it.each([['2026-11-02', false], ['1905-10-31', false], ['1905-11-02', true], ['2026-11-01', true], ['17/05/1990', false], ['1990-02-31', false]])(
    'nascimento %s vale: %s', (nascimento, vale) => {
      const campos = { ...iniciarFormulario(base), nascimento };
      expect(montarDados(campos) !== undefined).toBe(vale);
      expect(errosDoFormulario(campos).length === 0).toBe(vale);
    });

  it('avaliação nova vem com sexo e nascimento da anterior, sem as dobras, na data de hoje', () => {
    const campos = iniciarFormulario(undefined, { ...base, composicao });
    expect(campos).toMatchObject({ sexo: 'masculino', nascimento: '1990-05-17', tinhaComposicao: false, data: hoje() });
    expect(Object.values(campos.dobras).every((valor) => valor === '')).toBe(true);
    expect(hoje(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('medidas, circunferências e testes', () => {
  it('monta o corpo com textos aparados e números com vírgula', () => {
    const campos = {
      ...iniciarFormulario(base), objetivos: ' Força ', pesoKg: '70,25', alturaCm: '175',
      circunferencias: [{ chave: '1', nome: ' Cintura ', valor: '80,5' }],
      testes: [{ chave: '2', nome: 'Flexão', resultado: '20', unidade: 'rep' }],
    };
    expect(montarDados(campos)).toEqual({
      data: '2026-11-01', objetivos: 'Força', pesoKg: 70.25, alturaCm: 175,
      circunferencias: [{ nome: 'Cintura', valorCm: 80.5 }], testes: [{ nome: 'Flexão', resultado: '20', unidade: 'rep' }],
    });
  });

  it('aponta cada campo que falta', () => {
    const campos = {
      ...iniciarFormulario(base), data: '', pesoKg: '-1', circunferencias: [{ chave: '1', nome: '', valor: '0' }],
      testes: [{ chave: '2', nome: 'x', resultado: '', unidade: '' }],
    };
    expect(montarDados(campos)).toBeUndefined();
    expect(errosDoFormulario(campos).map((erro) => erro.campo)).toEqual([
      'data', 'pesoKg', 'circ-1-nome', 'circ-1-valor', 'teste-2-resultado', 'teste-2-unidade',
    ]);
  });

  it('a assinatura ignora o que o servidor acrescenta e percebe o que mudou', () => {
    const salvo = { ...base, objetivos: '', circunferencias: [], testes: [], fotos: [] };
    expect(assinatura(salvo)).toBe(assinatura({ data: '2026-11-01', composicao: {} }));
    expect(assinatura(salvo)).not.toBe(assinatura({ data: '2026-11-01', pesoKg: 70 }));
  });
});
