import { describe, expect, it } from 'vitest';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import { Treino } from '../../domain/treinos/entities/Treino';
import type { TreinoExercicioPrimitives } from '../../domain/treinos/entities/TreinoExercicio';

import { ModeloIncompativelError, ModelosPrescricao } from './ModelosPrescricao';

const item = {
  id: 'item', treinoId: 'modelo', exercicioId: 'supino', ordem: 0,
  seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: 10, tempoDescansoSegundos: 60,
  grupoId: null, metodo: 'normal', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
} satisfies TreinoExercicioPrimitives;

function exercicio(id: string, trackingType: 'reps_load' | 'cardio', isCustom = false) {
  return Exercise.create({ id, name: id, groupMuscles: ['Teste'], createdAt: new Date(0), trackingType, isCustom });
}

describe('Modelos de prescrição', () => {
  it('copia as recomendações conforme o acompanhamento de cada exercício', async () => {
    const corrida = { ...item, id: 'item-tempo', exercicioId: 'corrida', ordem: 1, duracaoRecomendadaSegundos: 300 };
    const treinos = { execute: async () => [Treino.create({ id: 'modelo', name: 'Treino A', createdAt: new Date(0) }).toPrimitives()] };
    const modelos = new ModelosPrescricao(treinos, { execute: async () => [item, corrida] }, {
      findById: async (id) => exercicio(id, id === 'supino' ? 'reps_load' : 'cardio'),
    });
    await expect(modelos.listar()).resolves.toEqual([{ id: 'modelo', nome: 'Treino A' }]);
    const rascunho = await modelos.carregar('modelo');
    expect(rascunho).toMatchObject([
      { id: 'supino', recomendacao: { series: 3, repeticoes: 8, cargaKg: 10, descansoSegundos: 60 } },
      { id: 'corrida', recomendacao: { duracaoSegundos: 300, descansoSegundos: 60 } },
    ]);
    expect(rascunho[1].recomendacao?.cargaKg).toBeUndefined();
    if (rascunho[0].recomendacao) rascunho[0].recomendacao.cargaKg = 20;
    expect(item.cargaPadrao).toBe(10);
  });

  it('identifica exercícios próprios e recusa exercícios que faltam no catálogo do aparelho', async () => {
    const modelos = new ModelosPrescricao({ execute: async () => [] }, { execute: async () => [item] }, {
      findById: async () => exercicio('supino', 'reps_load', true),
    });
    await expect(modelos.carregar('modelo')).resolves.toEqual([expect.objectContaining({ id: 'supino', proprio: true })]);
    const incompleto = new ModelosPrescricao({ execute: async () => [] }, { execute: async () => [item] }, {
      findById: async () => null,
    });
    await expect(incompleto.carregar('modelo')).rejects.toBeInstanceOf(ModeloIncompativelError);
  });
});
