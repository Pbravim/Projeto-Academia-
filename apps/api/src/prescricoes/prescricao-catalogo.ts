import type { ExercicioDePrescricao, TipoExercicioPrescrito } from '@academia/contracts';

export const tiposPrescritos: TipoExercicioPrescrito[] = ['reps_load', 'reps_only', 'cardio', 'hold'];
export const selecaoCatalogo = { id: true, name: true, trackingType: true, isCustom: true, mediaOnline: true } as const;

export function filtroCatalogoPrescricao(personalId: string) {
  return { deletedAt: null, OR: [{ isCustom: false, userId: null }, { isCustom: true, userId: personalId }] };
}

export function urlMidiaPrescrita(valor?: string | null) {
  if (!valor) return undefined;
  try {
    const url = new URL(valor);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function tipoPrescrito(tipo: string | null): TipoExercicioPrescrito {
  return tiposPrescritos.find((valor) => valor === tipo) ?? 'reps_load';
}

export function exercicioDoCatalogo(item: { id: string; name: string; trackingType: string | null; isCustom: boolean }): ExercicioDePrescricao {
  return { id: item.id, nome: item.name, tipo: tipoPrescrito(item.trackingType), ...(item.isCustom ? { proprio: true } : {}) };
}
