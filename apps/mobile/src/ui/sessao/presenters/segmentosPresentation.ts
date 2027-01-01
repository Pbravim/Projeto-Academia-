import type { SerieSegmentoPrimitives } from '../../../domain/sessoes/entities/SerieSegmento';
import { formatCarga, formatDuracao } from '../../shared/degrauFormatters';
import type { AppLocale } from '../../shared/i18n/core';

export type MetodoSessao = 'normal' | 'drop_set' | 'piramide' | 'rest_pause';

interface SerieMaeBase {
  cargaKg: number | null;
  repeticoes: number | null;
}

type SegmentoBase = Pick<SerieSegmentoPrimitives, 'ordem' | 'cargaKg' | 'repeticoes'>;

/** Métodos cujo template pré-cria um 2º degrau (Degrau 2 — prescrito). */
export function precisaDegrauPrescrito(metodo: string): boolean {
  return metodo === 'drop_set' || metodo === 'rest_pause';
}

/** Somente `rest_pause` exibe o campo de descanso do degrau. */
export function mostraDescanso(metodo: string): boolean {
  return metodo === 'rest_pause';
}

/** Volume da série-mãe + Σ degraus, para o chip de resumo da lista. */
export function volumeComDegraus(serie: SerieMaeBase, segmentos: SegmentoBase[] | undefined): number {
  const base = (serie.cargaKg ?? 0) * (serie.repeticoes ?? 0);
  const extra = (segmentos ?? []).reduce((sum, s) => sum + (s.cargaKg ?? 0) * (s.repeticoes ?? 0), 0);
  return base + extra;
}

interface SerieMetricInput {
  cargaKg: number | null;
  repeticoes: number | null;
  duracaoSegundos: number | null;
  distanciaMetros: number | null;
  intensidade: number | null;
}

/** Label de uma linha de série, adaptado ao `trackingType` do exercício. */
export function formatSerieMetric(
  serie: SerieMetricInput,
  trackingType: string,
  locale: AppLocale = 'pt-BR',
): string {
  switch (trackingType) {
    case 'cardio': {
      const parts: string[] = [];
      if (serie.duracaoSegundos != null) parts.push(formatDuracao(serie.duracaoSegundos));
      if (serie.distanciaMetros != null) parts.push(`${serie.distanciaMetros}m`);
      if (serie.intensidade != null) parts.push(`int. ${serie.intensidade}`);
      return parts.join(' · ') || '-';
    }
    case 'hold': {
      if (serie.duracaoSegundos == null) return '-';
      const duracao = formatDuracao(serie.duracaoSegundos);
      return serie.cargaKg ? `${duracao} · ${formatCarga(serie.cargaKg, locale)} kg` : duracao;
    }
    case 'reps_only':
      if (serie.repeticoes == null) return '-';
      return serie.cargaKg ? `${formatCarga(serie.cargaKg, locale)} kg × ${serie.repeticoes}` : `${serie.repeticoes} reps`;
    default:
      return serie.cargaKg != null && serie.repeticoes != null
        ? `${formatCarga(serie.cargaKg, locale)} kg × ${serie.repeticoes}`
        : '-';
  }
}
