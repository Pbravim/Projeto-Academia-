import { describe, expect, it } from 'vitest';

import { translate } from './core';

describe('textos da sessão que se contradiziam', () => {
  it('o segundo degrau não diz que veio do treino: a técnica também é escolhida na hora, até em sessão livre', () => {
    expect(translate('pt-BR', 'sessao.degrau.prescrito')).toBe('Degrau 2 da mesma série');
    expect(translate('en-US', 'sessao.degrau.prescrito')).not.toMatch(/prescribed/i);
  });

  it('a técnica diz que vale para o exercício inteiro', () => {
    expect(translate('pt-BR', 'sessao.detalhe.tecnicaLabel')).toBe('Técnica de todas as séries');
  });

  it('a semana do bloco e a do ciclo dizem do que são', () => {
    expect(translate('pt-BR', 'plano.sessao.semana', { semana: 1, total: 4 })).toBe('Semana 1 de 4 do bloco');
    expect(translate('pt-BR', 'plano.sessao.semanaDoCiclo', { semana: 1, total: 5 })).toBe('Ciclo inteiro: semana 1 de 5');
  });
});
