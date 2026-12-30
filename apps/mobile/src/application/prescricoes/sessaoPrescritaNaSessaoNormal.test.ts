import type { ExercicioDePrescricao } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import type { SerieRegistradaPrimitives } from '../../domain/sessoes/entities/SerieRegistrada';

import { idDoExercicioNaSessao, idLocalDoExercicioPrescrito, registrosParaOPersonal } from './sessaoPrescritaNaSessaoNormal';

const supino: ExercicioDePrescricao = { id: 'supino', nome: 'Supino', tipo: 'reps_load' };
const barra: ExercicioDePrescricao = { id: 'barra', nome: 'Barra fixa', tipo: 'reps_only' };
const prancha: ExercicioDePrescricao = { id: 'prancha', nome: 'Prancha', tipo: 'hold' };
const esteira: ExercicioDePrescricao = { id: 'esteira', nome: 'Esteira', tipo: 'cardio' };

const S = 'sessao-1';
const linha = (exercicio: ExercicioDePrescricao, substituidoPorExercicioId: string | null = null) =>
  ({ id: idDoExercicioNaSessao(S, exercicio.id), substituidoPorExercicioId });
let proxima = 0;
const serie = (de: ExercicioDePrescricao | string, over: Partial<SerieRegistradaPrimitives> = {}): SerieRegistradaPrimitives => ({
  id: `s${++proxima}`, sessaoExercicioId: typeof de === 'string' ? de : idDoExercicioNaSessao(S, de.id),
  tipoSerie: 'valida', ordem: proxima, cargaKg: null, repeticoes: null,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
});

describe('ids calculados', () => {
  it('o exercício criado no aparelho leva a conta do aluno, para não colidir no backup com outro aluno', () => {
    expect(idLocalDoExercicioPrescrito('aluno-a', 'supino')).toBe('prescrito-aluno-a-supino');
    expect(idLocalDoExercicioPrescrito('aluno-b', 'supino')).not.toBe(idLocalDoExercicioPrescrito('aluno-a', 'supino'));
  });

  it('a linha da sessão é própria de cada exercício da ficha', () => {
    expect(idDoExercicioNaSessao('s1', 'supino')).toBe('s1:supino');
  });
});

describe('resumo da sessão normal para o personal', () => {
  it('uma linha por série, na ordem da ficha e não na ordem em que foi feita', () => {
    const registros = registrosParaOPersonal([supino, barra], S, [linha(barra), linha(supino)], [
      serie(barra, { repeticoes: 6 }),
      serie(supino, { repeticoes: 8, cargaKg: 40 }),
      serie(supino, { repeticoes: 7, cargaKg: 42.5 }),
    ]);
    expect(registros).toEqual([
      { exercicioId: 'supino', repeticoes: 8, cargaKg: 40 },
      { exercicioId: 'supino', repeticoes: 7, cargaKg: 42.5 },
      { exercicioId: 'barra', repeticoes: 6 },
    ]);
  });

  it('séries do mesmo exercício saem na ordem em que foram registradas', () => {
    const segunda = serie(supino, { repeticoes: 5, cargaKg: 10, ordem: 2 });
    const primeira = serie(supino, { repeticoes: 9, cargaKg: 10, ordem: 1 });
    expect(registrosParaOPersonal([supino], S, [linha(supino)], [segunda, primeira]).map((r) => r.repeticoes)).toEqual([9, 5]);
  });

  it('tempo vai como duração; repetições sem carga não levam carga; carga zero é carga', () => {
    const registros = registrosParaOPersonal([prancha, esteira, barra, supino], S, [linha(prancha), linha(esteira), linha(barra), linha(supino)], [
      serie(prancha, { duracaoSegundos: 45 }),
      serie(esteira, { duracaoSegundos: 600.4 }),
      serie(barra, { repeticoes: 10, cargaKg: 5 }),
      serie(supino, { repeticoes: 8, cargaKg: 0 }),
    ]);
    expect(registros).toEqual([
      { exercicioId: 'prancha', duracaoSegundos: 45 },
      { exercicioId: 'esteira', duracaoSegundos: 600 },
      { exercicioId: 'barra', repeticoes: 10 },
      { exercicioId: 'supino', repeticoes: 8, cargaKg: 0 },
    ]);
  });

  it('dois exercícios da ficha nunca dividem séries, mesmo usando o mesmo exercício do aparelho', () => {
    const roscaA: ExercicioDePrescricao = { id: 'x', nome: 'Rosca A', tipo: 'reps_load' };
    const rosca: ExercicioDePrescricao = { id: 'y', nome: 'Rosca', tipo: 'reps_load' };
    const registros = registrosParaOPersonal([roscaA, rosca], S, [linha(roscaA), linha(rosca)], [
      serie(roscaA, { repeticoes: 10, cargaKg: 12 }),
      serie(rosca, { repeticoes: 8, cargaKg: 14 }),
    ]);
    expect(registros).toEqual([
      { exercicioId: 'x', repeticoes: 10, cargaKg: 12 },
      { exercicioId: 'y', repeticoes: 8, cargaKg: 14 },
    ]);
  });

  it('ficam de fora: aquecimento, exercício acrescentado na sessão e série que a API recusaria', () => {
    const registros = registrosParaOPersonal([supino, prancha], S, [linha(supino), { id: 'extra', substituidoPorExercicioId: null }, linha(prancha)], [
      serie(supino, { repeticoes: 15, cargaKg: 20, tipoSerie: 'aquecimento' }),
      serie(supino, { repeticoes: 0, cargaKg: 40 }),
      serie(supino, { repeticoes: 10000, cargaKg: 40 }),
      serie(supino, { repeticoes: 8, cargaKg: 10000 }),
      serie('extra', { repeticoes: 12, cargaKg: 10 }),
      serie(prancha, { duracaoSegundos: 0 }),
      serie(prancha, { duracaoSegundos: 90000 }),
      serie(prancha, {}),
    ]);
    // Carga fora do limite: a série conta, sem a carga.
    expect(registros).toEqual([{ exercicioId: 'supino', repeticoes: 8 }]);
  });

  it('exercício trocado durante a sessão fica de fora', () => {
    expect(registrosParaOPersonal([supino], S, [linha(supino, 'outro')], [serie(supino, { repeticoes: 8, cargaKg: 30 })])).toEqual([]);
  });

  it('exercício da ficha removido da sessão é ignorado', () => {
    expect(registrosParaOPersonal([supino], S, [], [serie(supino, { repeticoes: 8 })])).toEqual([]);
  });

  it('para em 300 registros, o limite da API', () => {
    const muitas = Array.from({ length: 320 }, () => serie(supino, { repeticoes: 5, cargaKg: 10 }));
    expect(registrosParaOPersonal([supino], S, [linha(supino)], muitas)).toHaveLength(300);
  });
});
