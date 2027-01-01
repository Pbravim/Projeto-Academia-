import type { ExercicioDePrescricao, RegistroExercicioPrescrito } from '@academia/contracts';

import type { SerieRegistradaPrimitives } from '../../domain/sessoes/entities/SerieRegistrada';

/** Limites do registro que a API aceita por sessão prescrita. */
const MAX_REGISTROS = 300;
const MAX_REPETICOES = 9999;
const MAX_CARGA_KG = 9999;
const MAX_DURACAO_SEGUNDOS = 86400;

/**
 * Id do exercício criado no aparelho do aluno para um exercício da ficha que não
 * está no catálogo. Leva a conta do aluno: no backup o id do exercício é único
 * entre todas as contas, e dois alunos do mesmo personal não podem disputá-lo
 * (nem o aluno disputar a linha do próprio personal).
 */
export function idLocalDoExercicioPrescrito(contaId: string, exercicioPrescritoId: string): string {
  return `prescrito-${contaId}-${exercicioPrescritoId}`;
}

/**
 * Id da linha da sessão normal que executa um exercício da ficha. É calculado, e
 * não sorteado, para que ao finalizar cada série volte ao exercício certo da
 * ficha sem depender de nome nem de qual exercício do aparelho foi usado.
 */
export function idDoExercicioNaSessao(sessaoId: string, exercicioPrescritoId: string): string {
  return `${sessaoId}:${exercicioPrescritoId}`;
}

/** A sessão veio de uma ficha do personal? Só as linhas da ficha levam o id da sessão no próprio id. */
export function sessaoVeioDaFicha(exercicios: readonly { id: string; sessaoTreinoId: string }[]): boolean {
  return exercicios.some((e) => e.id.startsWith(idDoExercicioNaSessao(e.sessaoTreinoId, '')));
}

interface ExercicioDaSessao { id: string; substituidoPorExercicioId: string | null }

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
 * por série válida, na ordem da ficha. Ficam de fora o aquecimento, os
 * exercícios acrescentados ou trocados durante a sessão e as séries que a API
 * recusaria.
 */
export function registrosParaOPersonal(
  exercicios: readonly ExercicioDePrescricao[],
  sessaoId: string,
  exerciciosDaSessao: readonly ExercicioDaSessao[],
  series: readonly SerieRegistradaPrimitives[],
): RegistroExercicioPrescrito[] {
  const registros: RegistroExercicioPrescrito[] = [];
  for (const exercicio of exercicios) {
    const linhaId = idDoExercicioNaSessao(sessaoId, exercicio.id);
    const linha = exerciciosDaSessao.find((e) => e.id === linhaId);
    // Exercício trocado durante a sessão: o que foi feito não é o que o personal prescreveu.
    if (!linha || linha.substituidoPorExercicioId) continue;
    const feitas = series
      .filter((serie) => serie.sessaoExercicioId === linhaId && serie.tipoSerie === 'valida')
      .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
    for (const serie of feitas) {
      const registro = registroDaSerie(exercicio, serie);
      if (registro) registros.push(registro);
      if (registros.length === MAX_REGISTROS) return registros;
    }
  }
  return registros;
}
