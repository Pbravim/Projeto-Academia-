import type { RegraProgressao } from '../plano/entities/Plano';

import type { SerieFeita } from './sessoesAnteriores';

export interface AlvoDoExercicio {
  /** Repetições da ficha (o piso, quando há faixa). */
  repeticoes: number | null;
  /** Teto da faixa; `null` quando a ficha pede um número só. */
  repeticoesMax: number | null;
}

export type TipoDeSugestao = 'subir-carga' | 'subir-reps' | 'repetir' | 'deload';

export interface SugestaoDoBloco {
  tipo: TipoDeSugestao;
  cargaKg: number;
  repeticoes: number;
  /** Carga de trabalho da última sessão, de onde a sugestão parte. */
  cargaAnteriorKg: number;
}

/** Fração da carga de trabalho numa semana de deload. */
export const FRACAO_DELOAD = 0.6;
const PASSO_FINO_ATE_KG = 20;

/** O passo da carga: 1 kg até 20 kg e 2,5 kg acima, nos dois sentidos (de 20 sobe 2,5 e desce 1). */
export function incrementoDeCarga(cargaKg: number, direcao: 1 | -1): number {
  const fino = direcao === 1 ? cargaKg < PASSO_FINO_ATE_KG : cargaKg <= PASSO_FINO_ATE_KG;
  return fino ? 1 : 2.5;
}

/**
 * Próxima carga a partir de `cargaKg`: +1 kg até 20 kg e +2,5 kg daí em diante,
 * ajustada para a primeira carga do seletor que alcança esse valor.
 */
export function proximaCarga(cargaKg: number, cargas: readonly number[]): number {
  const alvo = cargaKg + incrementoDeCarga(cargaKg, 1);
  return cargas.find((kg) => kg >= alvo) ?? alvo;
}

/** Maior carga do seletor que não passa de `cargaKg` (0 se nenhuma). */
function cargaAbaixoOuIgual(cargaKg: number, cargas: readonly number[]): number {
  let melhor = 0;
  for (const kg of cargas) if (kg <= cargaKg && kg > melhor) melhor = kg;
  return melhor;
}

/**
 * O que tentar hoje, pela regra do bloco e pelo que foi feito na última sessão
 * do exercício. `null` quando o bloco não tem regra, não há sessão anterior ou
 * falta de onde partir (exercício sem carga, ficha sem repetições).
 *
 * A carga de trabalho é a maior da última sessão; as séries mais leves
 * (aquecimento registrado, queda de carga) não entram na conta das repetições.
 */
export function sugerirPeloBloco(
  regra: RegraProgressao,
  ultimaSessao: readonly SerieFeita[] | null,
  alvo: AlvoDoExercicio,
  cargas: readonly number[],
): SugestaoDoBloco | null {
  if (regra === 'livre' || !ultimaSessao || ultimaSessao.length === 0) return null;

  const cargaAnteriorKg = Math.max(...ultimaSessao.map((serie) => serie.cargaKg));
  if (!(cargaAnteriorKg > 0)) return null;
  const deTrabalho = ultimaSessao.filter((serie) => serie.cargaKg === cargaAnteriorKg);
  const menorReps = Math.min(...deTrabalho.map((serie) => serie.repeticoes));

  const piso = alvo.repeticoes ?? menorReps;
  const teto = alvo.repeticoesMax != null && alvo.repeticoesMax > piso ? alvo.repeticoesMax : piso;
  if (!(piso >= 1)) return null;

  if (regra === 'deload') {
    const cargaKg = cargaAbaixoOuIgual(cargaAnteriorKg * FRACAO_DELOAD, cargas);
    return cargaKg > 0 ? { tipo: 'deload', cargaKg, repeticoes: piso, cargaAnteriorKg } : null;
  }

  if (regra === 'linear') {
    return menorReps >= piso
      ? { tipo: 'subir-carga', cargaKg: proximaCarga(cargaAnteriorKg, cargas), repeticoes: piso, cargaAnteriorKg }
      : { tipo: 'repetir', cargaKg: cargaAnteriorKg, repeticoes: piso, cargaAnteriorKg };
  }

  // Dupla progressão: primeiro as repetições sobem até o teto, depois a carga.
  if (menorReps >= teto) {
    return { tipo: 'subir-carga', cargaKg: proximaCarga(cargaAnteriorKg, cargas), repeticoes: piso, cargaAnteriorKg };
  }
  return { tipo: 'subir-reps', cargaKg: cargaAnteriorKg, repeticoes: Math.min(teto, Math.max(piso, menorReps + 1)), cargaAnteriorKg };
}
