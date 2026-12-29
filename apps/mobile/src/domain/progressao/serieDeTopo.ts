export interface SerieComCarga {
  cargaKg: number;
  repeticoes: number;
}

export type VariacaoDeTopo =
  | { tipo: 'carga'; valor: number }
  | { tipo: 'repeticoes'; valor: number }
  | { tipo: 'igual' };

/** A série mais pesada da sessão; no empate de carga, a de mais repetições. */
export function serieDeTopo<T extends SerieComCarga>(series: readonly T[]): T | null {
  let topo: T | null = null;
  for (const serie of series) {
    if (!topo || serie.cargaKg > topo.cargaKg || (serie.cargaKg === topo.cargaKg && serie.repeticoes > topo.repeticoes)) {
      topo = serie;
    }
  }
  return topo;
}

/** Como a série de topo mudou de uma sessão para a outra: primeiro pela carga, depois pelas repetições. */
export function variacaoDeTopo(atual: SerieComCarga, anterior: SerieComCarga): VariacaoDeTopo {
  const carga = Math.round((atual.cargaKg - anterior.cargaKg) * 10) / 10;
  if (carga !== 0) return { tipo: 'carga', valor: carga };
  const repeticoes = atual.repeticoes - anterior.repeticoes;
  if (repeticoes !== 0) return { tipo: 'repeticoes', valor: repeticoes };
  return { tipo: 'igual' };
}
