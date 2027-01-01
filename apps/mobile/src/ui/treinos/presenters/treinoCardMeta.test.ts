import { describe, expect, it } from 'vitest';

import { treinoCardMeta } from './treinoCardMeta';

describe('treinoCardMeta', () => {
  it('mostra quantos exercícios tem e quando foi feito pela última vez', () => {
    expect(treinoCardMeta({ exercicios: 6, ultimaSessao: '2026-12-28T10:00:00Z' }, 'pt-BR')).toBe('6 exercícios · último treino 28/12');
  });

  it('um exercício fica no singular; treino nunca feito diz isso', () => {
    expect(treinoCardMeta({ exercicios: 1, ultimaSessao: null }, 'pt-BR')).toBe('1 exercício · ainda não feito');
  });

  it('treino vazio avisa que não tem exercícios; sem resumo não mostra nada', () => {
    expect(treinoCardMeta({ exercicios: 0, ultimaSessao: null }, 'pt-BR')).toBe('sem exercícios · ainda não feito');
    expect(treinoCardMeta(undefined, 'pt-BR')).toBeNull();
  });
});
