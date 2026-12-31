import type { PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { filtrarCatalogo, gruposDoCatalogo } from './busca';
import { errosDoRascunho, montarConteudo } from './conteudo';
import { adicionar, alterarCampo, alterarLinha, mover, type Rascunho, rascunhoDaFicha, rascunhoVazio, remover } from './rascunho';

const com = (...ids: string[]) => ids.reduce((r, id) => adicionar(r, { id, nome: id.toUpperCase(), tipo: 'reps_load' }), rascunhoVazio());
const agrupar = (r: Rascunho, ...ids: string[]) => ids.reduce((atual, id) => alterarLinha(atual, id, { agrupado: true }), r);
const ordem = (r: Rascunho) => r.exercicios.map((linha) => `${linha.agrupado ? '+' : ''}${linha.id}`);

describe('corpo publicado a partir do rascunho', () => {
  it('leva números como digitados, faixa, método, grupos e duração', () => {
    let r: Rascunho = { ...com('a', 'b'), nome: '  Treino A  ' };
    r = adicionar(r, { id: 't', nome: 'Prancha', tipo: 'hold' });
    r = adicionar(r, { id: 'c', nome: 'C', tipo: 'reps_only' });
    r = adicionar(r, { id: 'd', nome: 'D', tipo: 'reps_load' });
    for (const [campo, valor] of [['series', '3'], ['repeticoes', '8'], ['repeticoesMax', '12'], ['cargaKg', '22,25'], ['descansoSegundos', '0']] as const) {
      r = alterarCampo(r, 'a', campo, valor);
    }
    r = alterarCampo(r, 't', 'duracaoSegundos', '45');
    r = agrupar(alterarLinha(r, 'a', { metodo: 'drop_set' }), 'b', 'd');
    expect(errosDoRascunho(r)).toEqual([]);
    expect(montarConteudo(r)).toEqual({
      nome: 'Treino A',
      exercicioIds: ['a', 'b', 't', 'c', 'd'],
      recomendacoes: [
        { exercicioId: 'a', series: 3, repeticoes: 8, repeticoesMax: 12, cargaKg: 22.25, descansoSegundos: 0, metodo: 'drop_set', grupo: 1 },
        { exercicioId: 'b', grupo: 1 },
        { exercicioId: 't', duracaoSegundos: 45 },
        { exercicioId: 'c', grupo: 2 },
        { exercicioId: 'd', grupo: 2 },
      ],
    });
  });

  it('sem recomendação nem instrução, não manda os campos', () => {
    expect(montarConteudo({ ...com('a'), nome: 'A' })).toEqual({ nome: 'A', exercicioIds: ['a'] });
  });

  it('a ficha publicada volta ao mesmo corpo, com instruções preservadas', () => {
    const ficha = {
      id: 'f', nome: 'Treino', versao: 4, exercicios: [
        { id: 'a', nome: 'A', tipo: 'reps_load', proprio: true, instrucoes: 'Devagar', recomendacao: { cargaKg: 22.125, grupo: 7, metodo: 'piramide' } },
        { id: 'b', nome: 'B', tipo: 'reps_only', recomendacao: { grupo: 7, series: 2 } },
      ],
    } as PrescricaoRecebida;
    const r = rascunhoDaFicha(ficha);
    expect(r.versaoBase).toBe(4);
    expect(r.exercicios[0].campos.cargaKg).toBe('22,125');
    expect(montarConteudo(r)).toEqual({
      nome: 'Treino', exercicioIds: ['a', 'b'],
      recomendacoes: [{ exercicioId: 'a', cargaKg: 22.125, metodo: 'piramide', grupo: 1 }, { exercicioId: 'b', series: 2, grupo: 1 }],
      detalhesExercicios: [{ exercicioId: 'a', instrucoes: 'Devagar' }],
    });
  });
});

describe('formato dos campos', () => {
  it('nome e exercícios são obrigatórios', () => {
    expect(errosDoRascunho(rascunhoVazio())).toEqual(['Dê um nome à ficha.', 'Adicione pelo menos um exercício.']);
  });

  it.each([['series', '0'], ['series', '2,5'], ['cargaKg', '-1'], ['cargaKg', 'dez'], ['descansoSegundos', '86401']] as const)(
    'recusa %s = %s', (campo, valor) => {
      expect(errosDoRascunho(alterarCampo({ ...com('a'), nome: 'A' }, 'a', campo, valor))).toHaveLength(1);
    });

  it('faixa invertida fica para a API recusar', () => {
    const r = alterarCampo(alterarCampo({ ...com('a'), nome: 'A' }, 'a', 'repeticoes', '12'), 'a', 'repeticoesMax', '8');
    expect(errosDoRascunho(r)).toEqual([]);
  });
});

describe('ordem e grupos', () => {
  it('não repete exercício e para em 50', () => {
    expect(com('a', 'a').exercicios).toHaveLength(1);
    expect(com(...Array.from({ length: 60 }, (_, i) => `e${i}`)).exercicios).toHaveLength(50);
  });

  it('mover troca os exercícios e mantém o desenho dos grupos', () => {
    const r = agrupar(com('a', 'b', 'c'), 'b');
    expect(ordem(mover(r, 'a', 1))).toEqual(['b', '+a', 'c']);
    expect(ordem(mover(r, 'a', -1))).toEqual(['a', '+b', 'c']);
  });

  it('tirar o primeiro de um grupo não junta o seguinte ao de cima', () => {
    expect(ordem(remover(agrupar(com('a', 'b', 'c'), 'c'), 'b'))).toEqual(['a', 'c']);
    expect(ordem(remover(agrupar(com('a', 'b', 'c'), 'b', 'c'), 'b'))).toEqual(['a', '+c']);
  });
});

describe('busca no catálogo', () => {
  const catalogo = [
    { id: '1', nome: 'Rosca direta', tipo: 'reps_load' as const, grupos: ['Biceps'] },
    { id: '2', nome: 'Elevação lateral', tipo: 'reps_load' as const, grupos: ['Ombros'] },
  ];
  it('por nome, sem acento, e por grupo muscular', () => {
    expect(filtrarCatalogo(catalogo, 'elevacao', '').map((item) => item.id)).toEqual(['2']);
    expect(filtrarCatalogo(catalogo, '', 'Biceps').map((item) => item.id)).toEqual(['1']);
    expect(filtrarCatalogo(catalogo, 'elevacao', 'Biceps')).toEqual([]);
    expect(gruposDoCatalogo(catalogo)).toEqual(['Biceps', 'Ombros']);
  });
});
