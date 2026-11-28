import type { ExercicioDePrescricao, TipoExercicioPrescrito } from '@academia/contracts';

export const tiposPrescritos: TipoExercicioPrescrito[] = ['reps_load', 'reps_only', 'cardio', 'hold'];
export const filtroCatalogoGlobal = { isCustom: false, userId: null, deletedAt: null } as const;
export const selecaoCatalogo = { id: true, name: true, trackingType: true } as const;

export function tipoPrescrito(tipo: string | null): TipoExercicioPrescrito {
  return tiposPrescritos.find((valor) => valor === tipo) ?? 'reps_load';
}

export function exercicioDoCatalogo(item: { id: string; name: string; trackingType: string | null }): ExercicioDePrescricao {
  return { id: item.id, nome: item.name, tipo: tipoPrescrito(item.trackingType) };
}
