import { describe, expect, it } from 'vitest';

import { type BlocoEditado, dataLocalIso, erroDaEstrutura, MODELOS_DE_PLANO, precisaDeDataInicio } from './EstruturaPlano';

const bloco = (over: Partial<BlocoEditado> = {}): BlocoEditado =>
  ({ id: null, nome: 'Bloco', objetivo: 'livre', semanas: 4, regra: 'livre', ...over });
const estrutura = (blocos: BlocoEditado[], over = {}) => ({ nome: 'Plano', dataInicio: '2027-01-04', blocos, ...over });

describe('erroDaEstrutura', () => {
  it('aceita um plano de um bloco sem fim e sem data', () => {
    expect(erroDaEstrutura(estrutura([bloco({ semanas: null })], { dataInicio: null }))).toBeNull();
  });

  it('aceita blocos com duração e o último sem fim', () => {
    expect(erroDaEstrutura(estrutura([bloco(), bloco({ semanas: 1 }), bloco({ semanas: null })]))).toBeNull();
  });

  it.each([
    ['sem-blocos', estrutura([])],
    ['nome-do-plano', estrutura([bloco()], { nome: '   ' })],
    ['nome-do-bloco', estrutura([bloco({ nome: '' })])],
    ['duracao', estrutura([bloco({ semanas: 0 })])],
    ['duracao', estrutura([bloco({ semanas: 1.5 })])],
    ['duracao', estrutura([bloco({ semanas: 53 })])],
    ['bloco-sem-fim-no-meio', estrutura([bloco({ semanas: null }), bloco()])],
    ['data-inicio', estrutura([bloco()], { dataInicio: '2027-02-30' })],
    ['data-inicio', estrutura([bloco()], { dataInicio: '04/01/2027' })],
    ['objetivo', estrutura([bloco({ objetivo: 'cardio' as never })])],
    ['regra', estrutura([bloco({ regra: 'magica' as never })])],
  ])('aponta %s', (erro, entrada) => {
    expect(erroDaEstrutura(entrada)).toBe(erro);
  });
});

describe('precisaDeDataInicio', () => {
  it('só o plano de um bloco sem fim dispensa a data', () => {
    expect(precisaDeDataInicio([{ semanas: null }])).toBe(false);
    expect(precisaDeDataInicio([{ semanas: 4 }])).toBe(true);
    expect(precisaDeDataInicio([{ semanas: 4 }, { semanas: null }])).toBe(true);
  });
});

describe('dataLocalIso', () => {
  it('usa o dia do calendário local, com zeros à esquerda', () => {
    expect(dataLocalIso(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
  });
});

describe('MODELOS_DE_PLANO', () => {
  it('todos os modelos são estruturas válidas', () => {
    for (const blocos of Object.values(MODELOS_DE_PLANO)) {
      const entrada = estrutura(blocos.map((b) => bloco({ nome: b.nomeChave, objetivo: b.objetivo, semanas: b.semanas, regra: b.regra })));
      expect(erroDaEstrutura(entrada)).toBeNull();
    }
    expect(MODELOS_DE_PLANO['4+1'].map((b) => b.semanas)).toEqual([4, 1]);
    expect(MODELOS_DE_PLANO['3+1'].map((b) => b.semanas)).toEqual([3, 1]);
    expect(MODELOS_DE_PLANO.linear8.map((b) => b.semanas)).toEqual([8]);
  });
});
