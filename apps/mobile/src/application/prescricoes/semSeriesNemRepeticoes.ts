/** Sem séries, sem repetições e sem duração: quem executa não sabe quanto fazer. Carga, descanso ou método não respondem isso. */
export function semSeriesNemRepeticoes(recomendacao?: { series?: number | null; repeticoes?: number | null; duracaoSegundos?: number | null }): boolean {
  return recomendacao?.series == null && recomendacao?.repeticoes == null && recomendacao?.duracaoSegundos == null;
}
