import type { ExercicioDePrescricao } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import type { SerieRegistradaPrimitives } from '../../domain/sessoes/entities/SerieRegistrada';

import { idLocalDoExercicioPrescrito, registrosParaOPersonal } from './sessaoPrescritaNaSessaoNormal';

const supino: ExercicioDePrescricao = { id: 'supino', nome: 'Supino', tipo: 'reps_load' };
const barra: ExercicioDePrescricao = { id: 'barra', nome: 'Barra fixa', tipo: 'reps_only' };
const prancha: ExercicioDePrescricao = { id: 'prancha', nome: 'Prancha', tipo: 'hold' };
const esteira: ExercicioDePrescricao = { id: 'esteira', nome: 'Esteira', tipo: 'cardio' };

let proxima = 0;
const serie = (sessaoExercicioId: string, over: Partial<SerieRegistradaPrimitives> = {}): SerieRegistradaPrimitives => ({
  id: `s${++proxima}`, sessaoExercicioId, tipoSerie: 'valida', ordem: proxima, cargaKg: null, repeticoes: null,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
});
const mesmoId = (...ex: ExercicioDePrescricao[]) => new Map(ex.map((e) => [e.id, e.id]));

describe('resumo da sessão normal para o personal', () => {
  it('uma linha por série, na ordem da ficha e não na ordem em que foi feita', () => {
    const registros = registrosParaOPersonal(
      [supino, barra], mesmoId(supino, barra),
      [{ id: 'se-barra', exercicioId: 'barra' }, { id: 'se-supino', exercicioId: 'supino' }],
      [
        serie('se-barra', { repeticoes: 6 }),
        serie('se-supino', { repeticoes: 8, cargaKg: 40 }),
        serie('se-supino', { repeticoes: 7, cargaKg: 42.5 }),
      ],
    );
    expect(registros).toEqual([
      { exercicioId: 'supino', repeticoes: 8, cargaKg: 40 },
      { exercicioId: 'supino', repeticoes: 7, cargaKg: 42.5 },
      { exercicioId: 'barra', repeticoes: 6 },
    ]);
  });

  it('séries do mesmo exercício saem na ordem em que foram registradas', () => {
    const segunda = serie('se', { repeticoes: 5, cargaKg: 10, ordem: 2 });
    const primeira = serie('se', { repeticoes: 9, cargaKg: 10, ordem: 1 });
    expect(registrosParaOPersonal([supino], mesmoId(supino), [{ id: 'se', exercicioId: 'supino' }], [segunda, primeira])
      .map((r) => r.repeticoes)).toEqual([9, 5]);
  });

  it('tempo vai como duração; repetições sem carga não levam carga', () => {
    const registros = registrosParaOPersonal(
      [prancha, esteira, barra], mesmoId(prancha, esteira, barra),
      [{ id: 'a', exercicioId: 'prancha' }, { id: 'b', exercicioId: 'esteira' }, { id: 'c', exercicioId: 'barra' }],
      [serie('a', { duracaoSegundos: 45 }), serie('b', { duracaoSegundos: 600.4 }), serie('c', { repeticoes: 10, cargaKg: 5 })],
    );
    expect(registros).toEqual([
      { exercicioId: 'prancha', duracaoSegundos: 45 },
      { exercicioId: 'esteira', duracaoSegundos: 600 },
      { exercicioId: 'barra', repeticoes: 10 },
    ]);
  });

  it('exercício criado no aparelho para a ficha volta com o id que o personal conhece', () => {
    const idLocal = idLocalDoExercicioPrescrito('supino');
    expect(idLocal).toBe('prescrito-supino');
    expect(registrosParaOPersonal([supino], new Map([['supino', idLocal]]), [{ id: 'se', exercicioId: idLocal }],
      [serie('se', { repeticoes: 8, cargaKg: 0 })])).toEqual([{ exercicioId: 'supino', repeticoes: 8, cargaKg: 0 }]);
  });

  it('ficam de fora: aquecimento, exercício acrescentado ou trocado na sessão e série que a API recusaria', () => {
    const registros = registrosParaOPersonal(
      [supino, prancha], mesmoId(supino, prancha),
      [{ id: 'se', exercicioId: 'supino' }, { id: 'extra', exercicioId: 'rosca' }, { id: 'p', exercicioId: 'prancha' }],
      [
        serie('se', { repeticoes: 15, cargaKg: 20, tipoSerie: 'aquecimento' }),
        serie('se', { repeticoes: 0, cargaKg: 40 }),
        serie('se', { repeticoes: 10000, cargaKg: 40 }),
        serie('se', { repeticoes: 8, cargaKg: 10000 }),
        serie('extra', { repeticoes: 12, cargaKg: 10 }),
        serie('p', { duracaoSegundos: 0 }),
        serie('p', { duracaoSegundos: 90000 }),
        serie('p', {}),
      ],
    );
    // Carga fora do limite: a série conta, sem a carga.
    expect(registros).toEqual([{ exercicioId: 'supino', repeticoes: 8 }]);
  });

  it('exercício da ficha sem correspondente no aparelho é ignorado', () => {
    expect(registrosParaOPersonal([supino], new Map(), [{ id: 'se', exercicioId: 'supino' }], [serie('se', { repeticoes: 8 })])).toEqual([]);
  });

  it('para em 300 registros, o limite da API', () => {
    const muitas = Array.from({ length: 320 }, () => serie('se', { repeticoes: 5, cargaKg: 10 }));
    expect(registrosParaOPersonal([supino], mesmoId(supino), [{ id: 'se', exercicioId: 'supino' }], muitas)).toHaveLength(300);
  });
});
