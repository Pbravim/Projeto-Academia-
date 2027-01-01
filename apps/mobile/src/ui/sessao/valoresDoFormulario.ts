import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { ehCargaOpcional } from '../../domain/exercises/cargaOpcional';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';
import type { AppLocale } from '../shared/i18n/core';

export interface ValoresIniciais {
  cargaKg: number | null;
  repeticoes: number | null;
  duracaoSegundos: number | null;
  intensidade: number | null;
  distanciaMetros: number | null;
  /** Vieram da última série desta sessão: o histórico de outras sessões não os substitui. */
  daUltimaSerie: boolean;
}

/** O campo de carga é opcional? Não quando o exercício herdou `reps_load` numa troca: aí a carga é exigida. */
export function aceitaCargaOpcional({ trackingTypeSnapshot: tipo, exercicioId }: SessaoExercicioPrimitives): boolean {
  return (tipo === 'reps_only' || tipo === 'hold') && ehCargaOpcional(exercicioId);
}

/**
 * Com que valores o formulário de série abre: os da última série registrada
 * nesta sessão ou, sem nenhuma, os prescritos. A tela desmonta ao voltar para a
 * lista, então é daqui que sai o "continuar de onde parei" ao reabrir.
 */
export function valoresIniciais(exercicio: SessaoExercicioPrimitives, series: readonly SerieComSegmentos[]): ValoresIniciais {
  const ultima = series.at(-1);
  if (ultima) {
    return {
      // Com carga opcional, a última série sem carga reabre sem carga.
      cargaKg: ehCargaOpcional(exercicio.exercicioId) ? ultima.cargaKg : ultima.cargaKg ?? exercicio.cargaPadrao,
      repeticoes: ultima.repeticoes ?? exercicio.execucoesRecomendadas,
      duracaoSegundos: ultima.duracaoSegundos ?? exercicio.duracaoRecomendadaSegundos,
      intensidade: ultima.intensidade,
      distanciaMetros: ultima.distanciaMetros,
      daUltimaSerie: true,
    };
  }
  return {
    cargaKg: exercicio.cargaPadrao,
    repeticoes: exercicio.execucoesRecomendadas,
    duracaoSegundos: exercicio.duracaoRecomendadaSegundos,
    intensidade: exercicio.intensidadeRecomendada,
    distanciaMetros: exercicio.distanciaRecomendadaMetros,
    daUltimaSerie: false,
  };
}

/**
 * Carga como texto do campo, com o separador decimal do idioma. Não usa `formatNumber`: o
 * separador de milhar dele ("1.000") seria relido como 1, e da quarta casa em diante ele arredonda.
 */
export function cargaParaCampo(cargaKg: number | null, locale: AppLocale): string {
  if (cargaKg === null) return '';
  return locale === 'pt-BR' ? String(cargaKg).replace('.', ',') : String(cargaKg);
}

/** Carga opcional digitada: `undefined` sem carga (vazio ou zero), `NaN` quando o texto não vale. */
export function lerCargaOpcional(texto: string): number | undefined {
  if (texto.trim() === '') return undefined;
  const carga = parseDecimalInput(texto);
  return carga >= 0 ? carga || undefined : NaN;
}

/**
 * Digitar sobre um "0" o substitui ("0" → "04" vira "4"). Só nesse caso: quem apaga
 * o "1" de "105" para escrever "205" precisa que o "05" do meio do caminho fique.
 */
export function semZeroAEsquerda(texto: string, anterior: string): string {
  return anterior === '0' ? texto.replace(/^0+(?=\d)/, '') : texto;
}
