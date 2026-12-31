import type { ExercicioDePrescricao, ParametrosPrescricao, TipoExercicioPrescrito } from '@academia/contracts';

import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';
import type { TreinoExercicioPrimitives } from '../../domain/treinos/entities/TreinoExercicio';
import type { ListTreinoExerciciosUseCase } from '../treinos/use-cases/ListTreinoExerciciosUseCase';
import type { ListTreinosUseCase } from '../treinos/use-cases/ListTreinosUseCase';

export class ModelosPrescricao {
  constructor(
    private readonly treinos: Pick<ListTreinosUseCase, 'execute'>,
    private readonly itens: Pick<ListTreinoExerciciosUseCase, 'execute'>,
    private readonly exercicios: Pick<ExerciseRepository, 'findById'>,
  ) {}

  async listar() {
    return (await this.treinos.execute()).map(({ id, name }) => ({ id, nome: name }));
  }

  async carregar(id: string): Promise<ExercicioDePrescricao[]> {
    const itens = await this.itens.execute(id);
    const exercicios = await Promise.all(itens.map(async (item) => {
      const fonte = (await this.exercicios.findById(item.exercicioId))?.toPrimitives();
      if (!fonte) throw new ModeloIncompativelError();
      return { id: fonte.id, nome: fonte.name, tipo: fonte.trackingType, recomendacao: copiarParametros(item, fonte.trackingType),
        ...(fonte.isCustom ? { proprio: true } : {}) };
    }));
    // Bi-sets do treino viram grupos da ficha: um número por trecho contínuo com o mesmo grupo.
    let numero = 0;
    itens.forEach((item, indice) => {
      if (!item.grupoId) return;
      if (itens[indice - 1]?.grupoId !== item.grupoId) numero += 1;
      exercicios[indice].recomendacao.grupo = numero;
    });
    if (!exercicios.length || exercicios.length > 50) throw new ModeloIncompativelError();
    return exercicios;
  }
}

export class ModeloIncompativelError extends Error {}

function copiarParametros(item: TreinoExercicioPrimitives, tipo: TipoExercicioPrescrito): ParametrosPrescricao {
  const porTempo = tipo === 'cardio' || tipo === 'hold';
  return {
    series: item.seriesRecomendadas ?? undefined,
    repeticoes: porTempo ? undefined : item.execucoesRecomendadas ?? undefined,
    cargaKg: tipo === 'reps_load' ? item.cargaPadrao ?? undefined : undefined,
    duracaoSegundos: porTempo ? item.duracaoRecomendadaSegundos ?? undefined : undefined,
    descansoSegundos: item.tempoDescansoSegundos ?? undefined,
    repeticoesMax: !porTempo && item.execucoesRecomendadas != null && item.execucoesMaximas != null
      && item.execucoesMaximas > item.execucoesRecomendadas ? item.execucoesMaximas : undefined,
    metodo: item.metodo === 'rest_pause' && !porTempo ? 'rest_pause'
      : (item.metodo === 'drop_set' || item.metodo === 'piramide') && tipo === 'reps_load' ? item.metodo : undefined,
  };
}
