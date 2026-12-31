import { describe, expect, it } from 'vitest';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import type { TreinoExercicioPrimitives } from '../../domain/treinos/entities/TreinoExercicio';

import { gruposDaFicha } from './gruposDaFicha';
import { ModelosPrescricao } from './ModelosPrescricao';

type Tipo = 'reps_load' | 'reps_only' | 'cardio' | 'hold';
const base = {
  treinoId: 'modelo', seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null, tempoDescansoSegundos: null,
  grupoId: null, metodo: 'normal', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
} satisfies Partial<TreinoExercicioPrimitives>;

/** Carrega como modelo um treino do aluno/personal com estes itens; o tipo vem do id (`a:reps_only`). */
async function carregar(itens: (Partial<TreinoExercicioPrimitives> & { exercicioId: string })[]) {
  const modelos = new ModelosPrescricao({ execute: async () => [] }, {
    execute: async () => itens.map((item, ordem) => ({ ...base, id: `item-${ordem}`, ordem, ...item })),
  }, {
    findById: async (id) => Exercise.create({
      id, name: `Exercício ${id}`, groupMuscles: ['Teste'], createdAt: new Date(0), trackingType: (id.split(':')[1] ?? 'reps_load') as Tipo,
    }),
  });
  return modelos.carregar('modelo');
}

describe('modelo de prescrição: método, faixa e bi-set do treino', () => {
  it('treino simples continua sem os campos novos', async () => {
    const [unico] = await carregar([{ exercicioId: 'a' }]);
    expect([unico.recomendacao?.metodo, unico.recomendacao?.repeticoesMax, unico.recomendacao?.grupo]).toEqual([undefined, undefined, undefined]);
  });

  it('leva o método e a faixa de repetições que cabem no tipo do exercício', async () => {
    const ficha = await carregar([
      { exercicioId: 'a', metodo: 'drop_set', execucoesMaximas: 12 },
      { exercicioId: 'b:reps_only', metodo: 'rest_pause' },
      // Não cabem: drop-set sem carga, método em exercício por tempo, teto que não passa do piso.
      { exercicioId: 'c:reps_only', metodo: 'piramide', execucoesMaximas: 8 },
      { exercicioId: 'd:hold', metodo: 'rest_pause', execucoesMaximas: 12 },
    ]);
    expect(ficha.map((e) => [e.recomendacao?.metodo, e.recomendacao?.repeticoesMax])).toEqual([
      ['drop_set', 12], ['rest_pause', undefined], [undefined, undefined], [undefined, undefined],
    ]);
  });

  it('bi-sets do treino viram grupos numerados, um por trecho contínuo', async () => {
    const ficha = await carregar([
      { exercicioId: 'a', grupoId: 'g-x' }, { exercicioId: 'b', grupoId: 'g-x' },
      { exercicioId: 'c', grupoId: 'g-y' }, { exercicioId: 'd', grupoId: 'g-y' }, { exercicioId: 'e', grupoId: 'g-y' },
      { exercicioId: 'solto' },
      // O mesmo grupo reaparece longe: é outro trecho, e sozinho não forma grupo.
      { exercicioId: 'f', grupoId: 'g-x' },
    ]);
    expect(ficha.map((e) => e.recomendacao?.grupo)).toEqual([1, 1, 2, 2, 2, undefined, 3]);
    expect(gruposDaFicha(ficha)).toEqual([1, 1, 2, 2, 2, undefined, undefined]);
  });
});

describe('gruposDaFicha', () => {
  const ex = (tipo: Tipo, grupo?: number) => ({ tipo, recomendacao: grupo === undefined ? undefined : { grupo } });

  it('numera pela ordem da ficha, não pelo número guardado', () => {
    expect(gruposDaFicha([ex('reps_load', 9), ex('reps_only', 9), ex('reps_load'), ex('reps_load', 2), ex('reps_load', 2)])).toEqual([1, 1, undefined, 2, 2]);
  });

  it('o mesmo número em dois trechos vira dois grupos; sozinho, nenhum', () => {
    expect(gruposDaFicha([ex('reps_load', 1), ex('reps_load', 1), ex('reps_load'), ex('reps_load', 1), ex('reps_load', 1), ex('reps_load', 1)]))
      .toEqual([1, 1, undefined, 2, 2, 2]);
    expect(gruposDaFicha([ex('reps_load', 1), ex('reps_load', 2), ex('reps_load', 1)])).toEqual([undefined, undefined, undefined]);
  });

  it('exercício por tempo fica de fora e separa quem está em volta', () => {
    expect(gruposDaFicha([ex('reps_load', 1), ex('hold', 1), ex('reps_load', 1), ex('reps_load', 1), ex('cardio', 1)]))
      .toEqual([undefined, undefined, 1, 1, undefined]);
    expect(gruposDaFicha([])).toEqual([]);
  });
});
