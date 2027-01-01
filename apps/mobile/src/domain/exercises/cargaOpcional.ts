/**
 * Exercícios do catálogo `reps_only`/`hold` que aceitam carga externa sem exigi-la
 * (#286). A lista vem de docs/exercises/revisao-carga-opcional-286.md. O tipo de
 * registro continua o mesmo: sem carga, a série grava `cargaKg: null`.
 */
const NUMEROS = [
  164, // bola de arremesso
  256, 257, // kettlebell
  258, 259, 260, 261, 262, 263, 264, 265, 267, 268, // manguito: halter, elástico, cabo
  281, 282, 284, 285, 286, // punho e antebraço com halter
  287, 288, 290, 291, 292, 296, 301, 303, 312, // quadril/joelho/tornozelo com faixa
];

export const IDS_COM_CARGA_OPCIONAL: ReadonlySet<string> = new Set(NUMEROS.map((n) => `seed-ex-${n}`));

export const ehCargaOpcional = (exercicioId: string): boolean => IDS_COM_CARGA_OPCIONAL.has(exercicioId);

/**
 * A carga que a série guarda: a informada em `reps_load`; em `reps_only`/`hold`, só a
 * maior que zero de um exercício com carga opcional. Nos demais casos, nenhuma.
 */
export function cargaGravada(trackingType: string, exercicioId: string, cargaKg: number | undefined): number | undefined {
  if (trackingType === 'reps_load') return cargaKg;
  if (trackingType !== 'reps_only' && trackingType !== 'hold') return undefined;
  return ehCargaOpcional(exercicioId) && cargaKg != null && cargaKg > 0 ? cargaKg : undefined;
}
