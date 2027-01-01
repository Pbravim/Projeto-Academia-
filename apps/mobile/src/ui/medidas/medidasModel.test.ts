import { describe, expect, it } from 'vitest';

import type { MedidaCorporalPrimitives } from '../../domain/medidas/medidas';

import {
  buildMedidasViewModel, camposDaMedida, lerFormulario, mascararNascimento, nascimentoDoTexto, textoDoNascimento, unidadeDaSerie,
} from './medidasModel';

const homem = { sexo: 'masculino', nascimento: '1996-06-15' } as const;
const dobras = { 'dobra.peito': 20, 'dobra.abdomen': 20, 'dobra.coxa': 20 };
const medida = (id: string, dia: number, valores: MedidaCorporalPrimitives['valores']): MedidaCorporalPrimitives =>
  ({ id, dataRegistro: new Date(2026, 11, dia, 10).toISOString(), valores, observacao: null });
// Como o repositório entrega: da mais recente para a mais antiga.
const lista = [
  medida('c', 30, { 'circ.cintura': 80, ...dobras }),
  medida('b', 20, { 'circ.cintura': 82 }),
  medida('a', 10, { 'circ.cintura': 84, 'circ.quadril': 100 }),
];

describe('buildMedidasViewModel', () => {
  it('sem medições fica vazio', () => {
    expect(buildMedidasViewModel([], homem, 'pt-BR', null)).toMatchObject({ vazio: true, ultima: null, series: [], pontos: [], historico: [] });
  });

  it('mostra a última medição com o percentual de gordura e o protocolo usado', () => {
    const vm = buildMedidasViewModel(lista, homem, 'pt-BR', null);
    expect(vm.ultima).toMatchObject({ gordura: '17,9%', protocolo: 'jp3' });
  });

  it('sem perfil não há percentual, e a série de gordura não é oferecida', () => {
    const vm = buildMedidasViewModel(lista, null, 'pt-BR', null);
    expect(vm.ultima).toMatchObject({ gordura: null, protocolo: null });
    expect(vm.series.map((s) => s.chave)).not.toContain('gordura');
  });

  it('oferece só as séries que têm dado, gordura primeiro, e seleciona a primeira', () => {
    const vm = buildMedidasViewModel(lista, homem, 'pt-BR', null);
    expect(vm.series.map((s) => s.chave)).toEqual(['gordura', 'circ.cintura', 'circ.quadril', 'dobra.peito', 'dobra.abdomen', 'dobra.coxa']);
    expect(vm.series.find((s) => s.selecionada)?.chave).toBe('gordura');
    expect(vm.unidade).toBe('%');
  });

  it('o gráfico vai da medição mais antiga para a mais recente, só onde a medida existe', () => {
    const vm = buildMedidasViewModel(lista, homem, 'pt-BR', 'circ.cintura');
    expect(vm.pontos.map((p) => p.value)).toEqual([84, 82, 80]);
    expect(vm.unidade).toBe('cm');
    expect(buildMedidasViewModel(lista, homem, 'pt-BR', 'circ.quadril').pontos.map((p) => p.value)).toEqual([100]);
  });

  it('série escolhida que deixou de existir cai na primeira disponível', () => {
    const vm = buildMedidasViewModel(lista, null, 'pt-BR', 'circ.pescoco');
    expect(vm.series.find((s) => s.selecionada)?.chave).toBe('circ.cintura');
  });

  it('o histórico conta as medidas de cada medição', () => {
    const vm = buildMedidasViewModel(lista, homem, 'pt-BR', null);
    expect(vm.historico.map((h) => [h.id, h.quantidade, h.gordura])).toEqual([['c', 4, '17,9%'], ['b', 1, null], ['a', 2, null]]);
  });

  it('dobra é em milímetros', () => {
    expect(unidadeDaSerie('dobra.coxa')).toBe('mm');
  });
});

describe('formulário', () => {
  it('aceita vírgula ou ponto e ignora campos vazios', () => {
    expect(lerFormulario({ 'circ.cintura': '82,5', 'circ.quadril': ' 98.0 ', 'circ.peito': '', 'dobra.coxa': '18' }))
      .toEqual({ valores: { 'circ.cintura': 82.5, 'circ.quadril': 98, 'dobra.coxa': 18 }, invalidas: [] });
  });

  it.each(['abc', '0', '-2', '501', '12cm', '1,2,3'])('aponta o campo com "%s" como inválido', (texto) => {
    expect(lerFormulario({ 'circ.cintura': texto })).toEqual({ valores: {}, invalidas: ['circ.cintura'] });
  });

  it('ao editar, devolve os valores no formato do idioma', () => {
    expect(camposDaMedida({ 'circ.cintura': 82.5, 'dobra.coxa': 18 }, 'pt-BR')).toEqual({ 'circ.cintura': '82,5', 'dobra.coxa': '18' });
    expect(lerFormulario(camposDaMedida({ 'circ.cintura': 82.5 }, 'pt-BR')).valores).toEqual({ 'circ.cintura': 82.5 });
    expect(lerFormulario(camposDaMedida({ 'circ.cintura': 82.5 }, 'en-US')).valores).toEqual({ 'circ.cintura': 82.5 });
  });
});

describe('data de nascimento', () => {
  const hoje = new Date(2026, 11, 30);

  it('lê DD/MM/AAAA e devolve no mesmo formato', () => {
    expect(nascimentoDoTexto('15/06/1996', hoje)).toBe('1996-06-15');
    expect(nascimentoDoTexto('5/6/1996', hoje)).toBe('1996-06-05');
    expect(textoDoNascimento('1996-06-15')).toBe('15/06/1996');
    expect(textoDoNascimento('')).toBe('');
  });

  it.each(['31/02/1996', '15/13/1996', '1996-06-15', '15/06/96', '31/12/2026', '01/01/1800', ''])('recusa "%s"', (texto) => {
    expect(nascimentoDoTexto(texto, hoje)).toBeNull();
  });

  it('põe as barras enquanto a pessoa digita', () => {
    expect(mascararNascimento('1')).toBe('1');
    expect(mascararNascimento('1506')).toBe('15/06');
    expect(mascararNascimento('15061996')).toBe('15/06/1996');
    expect(mascararNascimento('15/06/19969')).toBe('15/06/1996');
  });
});
