import { describe, expect, it } from 'vitest';

import { type BlocoPlano, type Plano, posicaoNoPlano, totalSemanasDoPlano } from './Plano';

const bloco = (id: string, ordem: number, semanas: number | null): BlocoPlano =>
  ({ id, nome: id, ordem, objetivo: 'livre', semanas, regra: 'livre' });

const plano = (dataInicio: string | null, blocos: BlocoPlano[]): Plano =>
  ({ id: 'p', nome: 'Plano', dataInicio, blocoAplicadoId: null, blocos });

/** Meio-dia local, para a data não depender do fuso da máquina. */
const dia = (ano: number, mes: number, d: number) => new Date(ano, mes - 1, d, 12);

const ciclo = plano('2027-01-04', [bloco('acumulacao', 1, 4), bloco('deload', 2, 1), bloco('forca', 3, 3)]);

describe('posicaoNoPlano', () => {
  it('sem blocos não há posição', () => {
    expect(posicaoNoPlano(plano('2027-01-04', []), dia(2027, 1, 4))).toBeNull();
  });

  it('plano de um bloco sem fim: sempre o mesmo bloco, sem total', () => {
    const p = posicaoNoPlano(plano(null, [bloco('unico', 1, null)]), dia(2030, 6, 1));
    expect(p).toMatchObject({ indiceBloco: 0, semanaNoBloco: 1, semanaNoPlano: 1, totalSemanas: null, encerrado: false, naoIniciado: false });
    expect(p?.bloco.id).toBe('unico');
  });

  it('o dia de início é a semana 1 do primeiro bloco', () => {
    expect(posicaoNoPlano(ciclo, dia(2027, 1, 4))).toMatchObject({ semanaNoPlano: 1, semanaNoBloco: 1, indiceBloco: 0, totalSemanas: 8 });
  });

  it('a semana vira de sete em sete dias contados do início', () => {
    expect(posicaoNoPlano(ciclo, dia(2027, 1, 10))).toMatchObject({ semanaNoPlano: 1 });
    expect(posicaoNoPlano(ciclo, dia(2027, 1, 11))).toMatchObject({ semanaNoPlano: 2, semanaNoBloco: 2, indiceBloco: 0 });
  });

  it('passa para o bloco seguinte ao fim da duração do anterior', () => {
    expect(posicaoNoPlano(ciclo, dia(2027, 1, 31))?.bloco.id).toBe('acumulacao'); // último dia da semana 4
    const deload = posicaoNoPlano(ciclo, dia(2027, 2, 1));
    expect(deload).toMatchObject({ semanaNoPlano: 5, semanaNoBloco: 1, indiceBloco: 1 });
    expect(deload?.bloco.id).toBe('deload');
    expect(posicaoNoPlano(ciclo, dia(2027, 2, 8))).toMatchObject({ semanaNoPlano: 6, semanaNoBloco: 1, indiceBloco: 2 });
    expect(posicaoNoPlano(ciclo, dia(2027, 2, 28))).toMatchObject({ semanaNoPlano: 8, semanaNoBloco: 3, indiceBloco: 2, encerrado: false });
  });

  it('depois do fim fica na última semana do último bloco, marcado como encerrado', () => {
    const fim = posicaoNoPlano(ciclo, dia(2027, 3, 1));
    expect(fim).toMatchObject({ semanaNoPlano: 9, semanaNoBloco: 3, indiceBloco: 2, encerrado: true });
  });

  it('antes da data de início vale a primeira semana, marcada como não iniciada', () => {
    expect(posicaoNoPlano(ciclo, dia(2026, 12, 29))).toMatchObject({ semanaNoPlano: 1, semanaNoBloco: 1, indiceBloco: 0, naoIniciado: true, encerrado: false });
  });

  it('um bloco sem fim no final segura o plano nele', () => {
    const p = plano('2027-01-04', [bloco('base', 1, 2), bloco('manutencao', 2, null)]);
    expect(posicaoNoPlano(p, dia(2027, 6, 7))).toMatchObject({ indiceBloco: 1, semanaNoBloco: 21, totalSemanas: null, encerrado: false });
  });

  it('ordena os blocos pela ordem, não pela posição na lista', () => {
    const p = plano('2027-01-04', [bloco('segundo', 2, 1), bloco('primeiro', 1, 1)]);
    expect(posicaoNoPlano(p, dia(2027, 1, 4))?.bloco.id).toBe('primeiro');
    expect(posicaoNoPlano(p, dia(2027, 1, 11))?.bloco.id).toBe('segundo');
  });

  it('data de início ilegível é tratada como plano sem calendário', () => {
    expect(posicaoNoPlano(plano('04/01/2027', [bloco('a', 1, 2), bloco('b', 2, 2)]), dia(2027, 3, 1))).toMatchObject({ indiceBloco: 0, semanaNoPlano: 1 });
  });

  it('atravessa a virada de horário sem perder nem ganhar um dia', () => {
    const p = plano('2027-03-01', [bloco('a', 1, 4), bloco('b', 2, 4)]);
    expect(posicaoNoPlano(p, new Date(2027, 2, 28, 23, 30))).toMatchObject({ semanaNoPlano: 4, indiceBloco: 0 });
    expect(posicaoNoPlano(p, new Date(2027, 2, 29, 0, 30))).toMatchObject({ semanaNoPlano: 5, indiceBloco: 1 });
  });
});

describe('totalSemanasDoPlano', () => {
  it('soma as durações e devolve null se algum bloco não tem fim', () => {
    expect(totalSemanasDoPlano([bloco('a', 1, 4), bloco('b', 2, 1)])).toBe(5);
    expect(totalSemanasDoPlano([bloco('a', 1, 4), bloco('b', 2, null)])).toBeNull();
    expect(totalSemanasDoPlano([])).toBe(0);
  });
});
