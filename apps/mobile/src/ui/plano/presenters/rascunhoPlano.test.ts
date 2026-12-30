import { describe, expect, it } from 'vitest';

import type { Plano, PosicaoNoPlano } from '../../../domain/plano/entities/Plano';

import {
  adicionarBloco, alterarBloco, alterarSemanas, aplicarModelo, criarRascunho, definirDia, diasParaGravar,
  moverBloco, paraEstrutura, removerBloco, resumoDoCiclo, semanaVazia,
} from './rascunhoPlano';

const planoPadrao: Plano = {
  id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b1',
  blocos: [{ id: 'b1', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
};
const semanaEmUso = { ...semanaVazia(), seg: 'tr-a', qui: 'tr-b' };
const inicial = () => criarRascunho(planoPadrao, { b1: semanaEmUso });

describe('rascunho do plano', () => {
  it('nasce do plano salvo, sem dias alterados', () => {
    const r = inicial();
    expect(r.blocos).toEqual([{ chave: 'b1', id: 'b1', nome: 'Bloco 1', objetivo: 'livre', semanas: null, regra: 'livre', semana: semanaEmUso, diasAlterados: [] }]);
    expect(paraEstrutura(r)).toEqual({ nome: 'Meu plano', dataInicio: null, blocos: [{ id: 'b1', nome: 'Bloco 1', objetivo: 'livre', semanas: null, regra: 'livre' }] });
  });

  it('bloco novo copia a semana do último e fecha a duração do bloco que ficou no meio', () => {
    const r = adicionarBloco(inicial(), 'Bloco 2');
    expect(r.blocos.map((b) => [b.chave, b.id, b.semanas])).toEqual([['b1', 'b1', 4], ['novo-1', null, 4]]);
    expect(r.blocos[1].semana).toEqual(semanaEmUso);
    expect(r.blocos[1].diasAlterados).toEqual(['seg', 'qui']);
    expect(adicionarBloco(r, 'Bloco 3').blocos[2].chave).toBe('novo-2');
  });

  it('não remove o único bloco; remove os demais', () => {
    expect(removerBloco(inicial(), 'b1').blocos).toHaveLength(1);
    const r = adicionarBloco(inicial(), 'Bloco 2');
    expect(removerBloco(r, 'b1').blocos.map((b) => b.chave)).toEqual(['novo-1']);
  });

  it('move blocos e nunca deixa um bloco sem fim no meio', () => {
    let r = adicionarBloco(inicial(), 'Bloco 2');
    r = alterarSemanas(r, 'novo-1', null);
    r = moverBloco(r, 'novo-1', -1);
    expect(r.blocos.map((b) => [b.chave, b.semanas])).toEqual([['novo-1', 4], ['b1', 4]]);
    expect(moverBloco(r, 'novo-1', -1)).toBe(r);
    expect(moverBloco(r, 'b1', 1)).toBe(r);
  });

  it('trocar o objetivo sugere a regra; a regra escolhida à mão é respeitada', () => {
    let r = alterarBloco(inicial(), 'b1', { objetivo: 'forca' });
    expect(r.blocos[0]).toMatchObject({ objetivo: 'forca', regra: 'linear' });
    r = alterarBloco(r, 'b1', { regra: 'dupla' });
    expect(r.blocos[0]).toMatchObject({ objetivo: 'forca', regra: 'dupla' });
    expect(alterarBloco(r, 'b1', { nome: 'Base' }).blocos[0]).toMatchObject({ nome: 'Base', regra: 'dupla' });
  });

  it('a duração fica entre 1 e 52, e só o último bloco pode ser sem fim', () => {
    let r = adicionarBloco(inicial(), 'Bloco 2');
    expect(alterarSemanas(r, 'b1', 0).blocos[0].semanas).toBe(1);
    expect(alterarSemanas(r, 'b1', 99).blocos[0].semanas).toBe(52);
    expect(alterarSemanas(r, 'b1', null)).toBe(r);
    r = alterarSemanas(r, 'novo-1', null);
    expect(r.blocos[1].semanas).toBeNull();
  });

  it('mexer num dia marca só aquele dia para gravar', () => {
    let r = definirDia(inicial(), 'b1', 'ter', 'tr-a');
    r = definirDia(r, 'b1', 'ter', null);
    r = definirDia(r, 'b1', 'seg', null);
    expect(r.blocos[0].semana).toMatchObject({ seg: null, ter: null, qui: 'tr-b' });
    expect(r.blocos[0].diasAlterados).toEqual(['ter', 'seg']);
  });

  it('modelo pronto troca os blocos e leva a semana em uso para todos', () => {
    const r = aplicarModelo(inicial(), '4+1', (chave) => chave.toUpperCase());
    expect(r.blocos.map((b) => [b.id, b.nome, b.objetivo, b.semanas, b.regra])).toEqual([
      [null, 'ACUMULACAO', 'hipertrofia', 4, 'dupla'],
      [null, 'DELOAD', 'deload', 1, 'deload'],
    ]);
    expect(r.blocos.every((b) => b.semana.seg === 'tr-a' && b.semana.qui === 'tr-b')).toBe(true);
    expect(new Set(r.blocos.map((b) => b.chave)).size).toBe(2);
  });

  it('depois de salvar, grava os dias alterados no id definitivo de cada bloco', () => {
    let r = adicionarBloco(inicial(), 'Deload');
    r = definirDia(r, 'b1', 'sab', 'tr-a');
    r = definirDia(r, 'novo-1', 'qui', null);
    const salvo: Plano = {
      ...planoPadrao,
      blocos: [
        { id: 'gerado', nome: 'Deload', ordem: 2, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
        { ...planoPadrao.blocos[0], semanas: 4 },
      ],
    };
    expect(diasParaGravar(r, salvo)).toEqual([
      { blocoId: 'b1', dia: 'sab', treinoId: 'tr-a' },
      { blocoId: 'gerado', dia: 'seg', treinoId: 'tr-a' },
      { blocoId: 'gerado', dia: 'qui', treinoId: null },
    ]);
  });
});

describe('resumoDoCiclo', () => {
  const ciclo: Plano = {
    ...planoPadrao, dataInicio: '2027-01-04',
    blocos: [
      { id: 'b1', nome: 'Acumulação', ordem: 1, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
      { id: 'b2', nome: 'Deload', ordem: 2, objetivo: 'deload', semanas: 1, regra: 'deload' },
    ],
  };
  const posicao = (over: Partial<PosicaoNoPlano> = {}): PosicaoNoPlano => ({
    bloco: ciclo.blocos[0], indiceBloco: 0, semanaNoBloco: 2, semanaNoPlano: 2, totalSemanas: 5, naoIniciado: false, encerrado: false, ...over,
  });

  it('plano de um bloco sem fim (ou ausente) é treino contínuo', () => {
    expect(resumoDoCiclo(planoPadrao, posicao({ bloco: planoPadrao.blocos[0] }))).toEqual({ tipo: 'continuo' });
    expect(resumoDoCiclo(null, null)).toEqual({ tipo: 'continuo' });
  });

  it('em andamento diz bloco e semana', () => {
    expect(resumoDoCiclo(ciclo, posicao())).toEqual({
      tipo: 'em-andamento', bloco: 'Acumulação', semanaNoBloco: 2, semanasDoBloco: 4, semanaNoPlano: 2, totalSemanas: 5,
    });
  });

  it('antes do início e depois do fim', () => {
    expect(resumoDoCiclo(ciclo, posicao({ naoIniciado: true, semanaNoBloco: 1 }))).toEqual({ tipo: 'nao-iniciado', bloco: 'Acumulação', dataInicio: '2027-01-04' });
    expect(resumoDoCiclo(ciclo, posicao({ encerrado: true, bloco: ciclo.blocos[1] }))).toEqual({ tipo: 'encerrado', bloco: 'Deload' });
  });
});
