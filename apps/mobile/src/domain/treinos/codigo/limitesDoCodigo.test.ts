import { describe, expect, it } from 'vitest';

import type { TreinoJsonExercicioV1, TreinoJsonV1 } from '../treino-json/TreinoJsonSchema';

import { problemaDoTreino } from './limitesDoCodigo';
import { nomeLivre } from './nomeLivre';

const exercicio: TreinoJsonExercicioV1 = { nome: 'Supino', metodo: 'normal' };
const treino = (extra: Partial<TreinoJsonV1> = {}): TreinoJsonV1 =>
  ({ schema: 'projeto-academia/treino@1', nome: 'Treino A', exercicios: [exercicio], ...extra });

describe('problemaDoTreino', () => {
  it('aceita os tetos exatos', () => {
    const noTeto = { ...exercicio, seriesAlvo: 99, repsAlvo: 999, repsMax: 999, rirAlvo: 5, descansoSegundos: 3600 };
    expect(problemaDoTreino(treino({
      nome: 'x'.repeat(200), objetivo: 'x'.repeat(2000), exercicios: Array.from({ length: 100 }, () => noTeto),
    }))).toBeNull();
  });

  it.each([
    [{ nome: 'A' }, 'nome'],
    [{ nome: 'x'.repeat(201) }, 'nome'],
    [{ objetivo: 'x'.repeat(2001) }, 'objetivo'],
    [{ exercicios: [] }, 'exercicios'],
    [{ exercicios: Array.from({ length: 101 }, () => exercicio) }, 'exercicios'],
  ])('recusa no treino %#', (extra, campo) => {
    const problema = problemaDoTreino(treino(extra));
    expect(problema).toMatchObject({ tipo: 'limite', campo });
    expect(problema?.posicao).toBeUndefined();
  });

  it.each([
    [{ nome: 'x'.repeat(201) }, 'nome'],
    [{ equipamento: 'x'.repeat(101) }, 'equipamento'],
    [{ grupo: 'x'.repeat(21) }, 'grupo'],
    [{ seriesAlvo: 100 }, 'seriesAlvo'],
    [{ repsAlvo: 1000 }, 'repsAlvo'],
    [{ repsMax: 1000 }, 'repsMax'],
    [{ repsAlvo: 10, repsMax: 8 }, 'repsMax'],
    [{ rirAlvo: 6 }, 'rirAlvo'],
    [{ descansoSegundos: 3601 }, 'descansoSegundos'],
    [{ seriesAlvo: 1.5 }, 'seriesAlvo'],
    [{ duracaoSegundos: 86_401 }, 'duracaoSegundos'],
    [{ distanciaMetros: 1_000_001 }, 'distanciaMetros'],
    [{ intensidade: -1 }, 'intensidade'],
  ])('aponta o exercício e o campo %#', (extra, campo) => {
    const problema = problemaDoTreino(treino({ exercicios: [exercicio, { ...exercicio, ...extra }] }));
    expect(problema).toMatchObject({ campo, posicao: 2 });
  });

  it('caractere de controle é um problema à parte; quebra de linha vira espaço', () => {
    expect(problemaDoTreino(treino({ nome: 'Treino\u0000A' }))).toMatchObject({ tipo: 'caractere', campo: 'nome' });
    expect(problemaDoTreino(treino({ objetivo: 'um\ndois' }))).toBeNull();
  });
});

describe('nomeLivre', () => {
  it('mantém o nome livre e numera o repetido, ignorando caixa e espaços', () => {
    expect(nomeLivre('Treino A', ['Treino B'])).toBe('Treino A');
    expect(nomeLivre('Treino A', ['treino  a'])).toBe('Treino A (2)');
    expect(nomeLivre('Treino A (2)', ['Treino A', 'Treino A (2)'])).toBe('Treino A (3)');
  });
});
