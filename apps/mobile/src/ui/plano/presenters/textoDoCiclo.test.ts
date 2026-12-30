import { describe, expect, it } from 'vitest';

import { translate } from '../../shared/i18n/core';

import { dataLocal, textoDoCiclo } from './textoDoCiclo';

const t = (chave: string, params?: Record<string, string | number>) => translate('pt-BR', chave, params);

describe('textoDoCiclo', () => {
  it('quem treina sem periodizar não vê linha de ciclo', () => {
    expect(textoDoCiclo({ tipo: 'continuo' }, t, 'pt-BR')).toBeNull();
  });

  it('em andamento: semana do bloco, com ou sem total', () => {
    expect(textoDoCiclo({ tipo: 'em-andamento', bloco: 'Acumulação', semanaNoBloco: 2, semanasDoBloco: 4, semanaNoPlano: 2, totalSemanas: 5 }, t, 'pt-BR'))
      .toBe('Semana 2 de 4 · Acumulação');
    expect(textoDoCiclo({ tipo: 'em-andamento', bloco: 'Manutenção', semanaNoBloco: 7, semanasDoBloco: null, semanaNoPlano: 9, totalSemanas: null }, t, 'pt-BR'))
      .toBe('Semana 7 · Manutenção');
  });

  it('antes do início diz quando começa; depois do fim, que o ciclo acabou', () => {
    expect(textoDoCiclo({ tipo: 'nao-iniciado', bloco: 'Acumulação', dataInicio: '2027-01-04' }, t, 'pt-BR')).toBe('Acumulação começa em 04/01');
    expect(textoDoCiclo({ tipo: 'encerrado', bloco: 'Deload' }, t, 'pt-BR')).toBe('Ciclo concluído · Deload');
  });

  it('a data do plano é lida no calendário local', () => {
    const d = dataLocal('2027-01-04');
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 0, 4]);
  });
});
