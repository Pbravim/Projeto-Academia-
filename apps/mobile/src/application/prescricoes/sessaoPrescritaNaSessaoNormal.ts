import type { ExercicioDePrescricao, RegistroExercicioPrescrito } from '@academia/contracts';

import type { SerieRegistradaPrimitives } from '../../domain/sessoes/entities/SerieRegistrada';

/** Limites do registro que a API aceita por sessão prescrita. */
const MAX_REGISTROS = 300;
const MAX_REPETICOES = 9999;
const MAX_CARGA_KG = 9999;
const MAX_DURACAO_SEGUNDOS = 86400;

/**
 * Id do exercício criado no aparelho do aluno para um exercício da ficha que não
 * está no catálogo. Não reaproveita o id do personal: o exercício dele é outra
 * linha na conta dele, e o backup do aluno não pode disputá-la.
 */
export function idLocalDoExercicioPrescrito(exercicioPrescritoId: string): string {
  return `prescrito-${exercicioPrescritoId}`;
}

interface ExercicioDaSessao { id: string; exercicioId: string }

function registroDaSerie(exercicio: ExercicioDePrescricao, serie: SerieRegistradaPrimitives): RegistroExercicioPrescrito | null {
  const exercicioId = exercicio.id;
  if (exercicio.tipo === 'cardio' || exercicio.tipo === 'hold') {
    const duracaoSegundos = serie.duracaoSegundos == null ? 0 : Math.round(serie.duracaoSegundos);
    return duracaoSegundos >= 1 && duracaoSegundos <= MAX_DURACAO_SEGUNDOS ? { exercicioId, duracaoSegundos } : null;
  }
  const repeticoes = serie.repeticoes;
  if (repeticoes == null || !Number.isInteger(repeticoes) || repeticoes < 1 || repeticoes > MAX_REPETICOES) return null;
  const cargaKg = serie.cargaKg;
  return exercicio.tipo === 'reps_load' && cargaKg != null && cargaKg >= 0 && cargaKg <= MAX_CARGA_KG
    ? { exercicioId, repeticoes, cargaKg }
    : { exercicioId, repeticoes };
}

/**
 * O que foi feito na sessão normal, no formato que o personal recebe: uma linha
 * por série válida, na ordem da ficha. `idLocalPara` diz qual exercício do
 * aparelho representou cada exercício da ficha. Ficam de fora o aquecimento, os
 * exercícios acrescentados ou trocados durante a sessão e as séries que a API
 * recusaria.
 */
export function registrosParaOPersonal(
  exercicios: readonly ExercicioDePrescricao[],
  idLocalPara: ReadonlyMap<string, string>,
  exerciciosDaSessao: readonly ExercicioDaSessao[],
  series: readonly SerieRegistradaPrimitives[],
): RegistroExercicioPrescrito[] {
  const registros: RegistroExercicioPrescrito[] = [];
  for (const exercicio of exercicios) {
    const idLocal = idLocalPara.get(exercicio.id);
    if (!idLocal) continue;
    const daSessao = new Set(exerciciosDaSessao.filter((e) => e.exercicioId === idLocal).map((e) => e.id));
    const feitas = series
      .filter((serie) => daSessao.has(serie.sessaoExercicioId) && serie.tipoSerie === 'valida')
      .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
    for (const serie of feitas) {
      const registro = registroDaSerie(exercicio, serie);
      if (registro) registros.push(registro);
      if (registros.length === MAX_REGISTROS) return registros;
    }
  }
  return registros;
}
