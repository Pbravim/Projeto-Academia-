import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';

export interface ValoresIniciais {
  cargaKg: number | null;
  repeticoes: number | null;
  duracaoSegundos: number | null;
  intensidade: number | null;
  distanciaMetros: number | null;
  /** Vieram da última série desta sessão: o histórico de outras sessões não os substitui. */
  daUltimaSerie: boolean;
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
      cargaKg: ultima.cargaKg ?? exercicio.cargaPadrao,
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

/** "040" → "40", ao digitar sobre um zero; "0", "0,5" e "0.5" ficam como estão. */
export function semZeroAEsquerda(texto: string): string {
  return texto.replace(/^0+(?=\d)/, '');
}
