import { describe, expect, it } from 'vitest';

import { enUS } from './translations/en-US';
import { ptBR } from './translations/pt-BR';
import { translate } from './core';

/** #273 B4 e #170: o mesmo conceito com um nome só em cada idioma. */

const textos = (no: unknown): string[] => (typeof no === 'string' ? [no] : Object.values(no as object).flatMap(textos));

describe('um nome para cada coisa', () => {
  it('pt-BR: sempre "1RM estimado"', () => {
    const comRM = textos(ptBR).filter((t) => /1RM/.test(t));
    expect(comRM.length).toBeGreaterThan(5);
    expect(comRM.filter((t) => !/1RM estimado/.test(t) || /e1RM/.test(t))).toEqual([]);
  });

  it('en-US: sempre "e1RM"', () => {
    const comRM = textos(enUS).filter((t) => /1RM/.test(t));
    expect(comRM.length).toBeGreaterThan(5);
    expect(comRM.filter((t) => /(?<!e)1RM/.test(t))).toEqual([]);
  });

  it('a ação é "Apagar histórico" na Evolução e em Configurações', () => {
    for (const locale of ['pt-BR', 'en-US'] as const) {
      expect(translate(locale, 'dashboard.home.resetarHistorico')).toBe(translate(locale, 'perfil.config.apagarHistorico'));
      expect(translate(locale, 'dashboard.home.confirmResetLabel')).toBe(translate(locale, 'perfil.config.confirmApagarLabel'));
    }
    expect(textos(ptBR).filter((t) => /reset/i.test(t))).toEqual([]);
  });

  it('nenhum texto em português chama a aba Evolução de "dashboard"', () => {
    expect(textos(ptBR).filter((t) => /dashboard/i.test(t))).toEqual([]);
  });
});
