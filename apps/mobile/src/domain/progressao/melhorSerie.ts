import { calcularE1RM } from './calcularE1RM';

interface SerieComparavel {
  id: string;
  cargaKg: number | null;
  repeticoes: number | null;
}

/**
 * Melhor série (maior 1RM estimado) do exercício na sessão, para o destaque de recorde.
 * Só destaca com 2+ séries comparáveis, e nunca uma série sem carga (0 kg) — #168.
 */
export function melhorSerieDaSessaoId(series: SerieComparavel[]): string | null {
  let comparaveis = 0;
  let melhorId: string | null = null;
  let melhorE1rm = 0;
  for (const s of series) {
    if (s.cargaKg == null || s.repeticoes == null) continue;
    comparaveis += 1;
    const e1rm = calcularE1RM(s.cargaKg, s.repeticoes);
    if (e1rm > melhorE1rm) {
      melhorId = s.id;
      melhorE1rm = e1rm;
    }
  }
  return comparaveis >= 2 ? melhorId : null;
}
