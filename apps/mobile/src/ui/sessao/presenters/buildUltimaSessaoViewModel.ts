import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { ehSerieForcaValida, type SerieParaPR } from '../../../domain/progressao/personalRecords';
import {
  compararSerie,
  type SerieComCargaOpcional,
  type SerieFeita,
  sessoesAnterioresComCargaOpcional,
  sessoesAnterioresDoExercicio,
  type Tendencia,
} from '../../../domain/progressao/sessoesAnteriores';
import type { AppLocale } from '../../shared/i18n/core';
import { translate } from '../../shared/i18n/core';
import { formatNumber, formatShortDate } from '../../shared/i18n/formatters';
import { cargaParaCampo } from '../valoresDoFormulario';

import { formatSerieMetric } from './segmentosPresentation';

/** Última sessão + até três antes dela. */
const SESSOES_EXIBIDAS = 4;

export interface SerieDaUltimaSessao {
  ordem: number;
  texto: string;
  /** `feita`: já há série de hoje nessa posição; `proxima`: é a que falta superar agora. */
  estado: 'feita' | 'proxima' | 'pendente';
}

export interface ComparacaoDaSerie {
  tendencia: Tendencia;
  texto: string;
}

export interface UltimaSessaoViewModel {
  data: string;
  series: SerieDaUltimaSessao[];
  anteriores: { data: string; resumo: string }[];
  /** Por id da série de hoje: como ela ficou contra a da mesma posição na última sessão. */
  comparacoes: Map<string, ComparacaoDaSerie>;
}

const CHAVE: Record<Tendencia, string> = { acima: 'progressao.vsAcima', igual: 'progressao.vsIgual', abaixo: 'progressao.vsAbaixo' };

export function buildUltimaSessaoViewModel(
  seriesDeHoje: SerieParaPR[], historico: ExecucaoExercicio[], locale: AppLocale,
): UltimaSessaoViewModel | null {
  const [ultima, ...anteriores] = sessoesAnterioresDoExercicio(historico, SESSOES_EXIBIDAS);
  if (!ultima) return null;

  const texto = (serie: SerieFeita) => `${formatNumber(serie.cargaKg, locale)} kg × ${serie.repeticoes}`;
  const validasDeHoje = [...seriesDeHoje]
    .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id))
    .filter(ehSerieForcaValida);

  const comparacoes = new Map<string, ComparacaoDaSerie>();
  validasDeHoje.forEach((serie, posicao) => {
    const anterior = ultima.series[posicao];
    if (!anterior) return;
    const tendencia = compararSerie(serie, anterior);
    comparacoes.set(serie.id, { tendencia, texto: translate(locale, CHAVE[tendencia], { serie: texto(anterior) }) });
  });

  return {
    data: formatShortDate(ultima.dataExecucao, locale),
    series: ultima.series.map((serie, posicao) => ({
      ordem: posicao + 1,
      texto: texto(serie),
      estado: posicao < validasDeHoje.length ? 'feita' : posicao === validasDeHoje.length ? 'proxima' : 'pendente',
    })),
    anteriores: anteriores.map((sessao) => ({
      data: formatShortDate(sessao.dataExecucao, locale),
      resumo: sessao.series.map(texto).join(' · '),
    })),
    comparacoes,
  };
}

/**
 * "2,5 kg × 12", "12 reps · sem carga", "30s · 8 kg" ou "30s · sem carga". Sem `formatarCarga`, a carga sai exata,
 * sem arredondar.
 */
export function textoDaSerieComCargaOpcional(
  serie: SerieComCargaOpcional, locale: AppLocale, formatarCarga: (kg: number, locale: AppLocale) => string = cargaParaCampo,
): string {
  const porTempo = serie.repeticoes === null;
  const feito = formatSerieMetric(
    { ...serie, cargaKg: null, distanciaMetros: null, intensidade: null }, porTempo ? 'hold' : 'reps_only', locale,
  );
  if (serie.cargaKg === null) return `${feito} · ${translate(locale, 'progressao.semCarga')}`;
  const carga = `${formatarCarga(serie.cargaKg, locale)} kg`;
  return porTempo ? `${feito} · ${carga}` : `${carga} × ${serie.repeticoes}`;
}

/**
 * Última sessão de um exercício de carga opcional (#292): cada série com a carga que teve
 * ou "sem carga". Nenhuma fica marcada "a superar": em reabilitação o app não pede mais carga.
 */
export function buildUltimaSessaoCargaOpcionalViewModel(
  seriesDeHoje: Pick<SerieParaPR, 'tipoSerie'>[], historico: ExecucaoExercicio[], locale: AppLocale,
): UltimaSessaoViewModel | null {
  const [ultima, ...anteriores] = sessoesAnterioresComCargaOpcional(historico, SESSOES_EXIBIDAS);
  if (!ultima) return null;

  const texto = (serie: SerieComCargaOpcional) => textoDaSerieComCargaOpcional(serie, locale);
  const feitasHoje = seriesDeHoje.filter((serie) => serie.tipoSerie === 'valida').length;

  return {
    data: formatShortDate(ultima.dataExecucao, locale),
    series: ultima.series.map((serie, posicao) => ({
      ordem: posicao + 1, texto: texto(serie), estado: posicao < feitasHoje ? 'feita' : 'pendente',
    })),
    anteriores: anteriores.map((sessao) => ({
      data: formatShortDate(sessao.dataExecucao, locale),
      resumo: sessao.series.map(texto).join(' | '),
    })),
    comparacoes: new Map(),
  };
}
