import type { ExerciseAlternativeSyncRow, SyncChanges } from '@academia/contracts';

import { FLEXAO_ID_ANTIGO, idAtualDoExercicio } from '../../domain/exercises/exercicioUnificado';

/**
 * O que veio do servidor, com o ID antigo da flexão trocado pelo atual. As linhas antigas
 * do servidor citam o ID antigo até subirem por outra edição, e as de ficha para sempre: nelas ele não
 * muda o exercício de um item já gravado.
 */
export function trocarExerciciosUnificados(mudancas: SyncChanges): SyncChanges {
  return {
    ...mudancas,
    exercises: mudancas.exercises.filter((e) => e.id !== FLEXAO_ID_ANTIGO),
    treinoExercicios: mudancas.treinoExercicios.map((t) => ({ ...t, exercicioId: idAtualDoExercicio(t.exercicioId) })),
    sessaoExercicios: mudancas.sessaoExercicios.map((s) => ({
      ...s,
      exercicioId: idAtualDoExercicio(s.exercicioId),
      substituidoPorExercicioId: s.substituidoPorExercicioId && idAtualDoExercicio(s.substituidoPorExercicioId),
    })),
    ...(mudancas.exerciseAlternatives && { exerciseAlternatives: trocarAlternativas(mudancas.exerciseAlternatives) }),
  };
}

/** Dois pares podem virar o mesmo: fica o mais recente, e some o que apontaria para o próprio exercício. */
function trocarAlternativas(pares: ExerciseAlternativeSyncRow[]): ExerciseAlternativeSyncRow[] {
  const porPar = new Map<string, ExerciseAlternativeSyncRow>();
  for (const original of pares) {
    const par = { ...original, exercicioId: idAtualDoExercicio(original.exercicioId), alternativaId: idAtualDoExercicio(original.alternativaId) };
    if (par.exercicioId === par.alternativaId) continue;
    const chave = `${par.exercicioId}|${par.alternativaId}`;
    const outro = porPar.get(chave);
    if (!outro || momento(par) > momento(outro)) porPar.set(chave, par);
  }
  return [...porPar.values()];
}

/** Como no servidor: a exclusão leva a hora em `deletedAt`, e `updatedAt` pode estar atrasado. */
function momento({ updatedAt, deletedAt }: ExerciseAlternativeSyncRow): string {
  return [updatedAt ?? '', deletedAt ?? ''].sort()[1];
}
