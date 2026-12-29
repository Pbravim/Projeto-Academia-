const PASSO_FINO_ATE = 20;
const CARGA_MAXIMA = 200;

function montarCargas(): number[] {
  const cargas = new Set<number>();
  // Até 20 kg: de 1 em 1 e de 2,5 em 2,5 (halteres e anilhas pequenas).
  for (let kg = 0; kg <= PASSO_FINO_ATE; kg += 1) cargas.add(kg);
  for (let kg = 0; kg <= CARGA_MAXIMA; kg += 2.5) cargas.add(kg);
  return [...cargas].sort((a, b) => a - b);
}

/** Cargas do seletor: 0, 1, 2, 2.5, 3 … 20 e, daí em diante, de 2,5 em 2,5 até 200 kg. */
export const KG_VALUES: readonly number[] = montarCargas();

/** Posição da carga mais próxima no seletor; no empate fica com a maior, como o arredondamento anterior. */
export function kgToIndex(kg: number): number {
  let melhor = 0;
  for (let i = 1; i < KG_VALUES.length; i += 1) {
    if (Math.abs(KG_VALUES[i] - kg) <= Math.abs(KG_VALUES[melhor] - kg)) melhor = i;
  }
  return melhor;
}

/** A carga existe no seletor? As demais só entram digitando. */
export function cargaEstaNoSeletor(kg: number): boolean {
  return KG_VALUES.includes(kg);
}
