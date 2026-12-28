import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import {
  chaveDiaLocal, filtrarPeriodo, mediaMensal, mediaMovel7Dias, mediaSemanal, type MediaComVariacao,
  type PeriodoPeso, PERIODOS_PESO, valoresPorDia, variacaoPeriodo,
} from '../../../domain/peso/estatisticasPeso';
import { type AppLocale, translate } from '../../shared/i18n/core';
import { formatFixedDecimal, formatShortDate } from '../../shared/i18n/formatters';

import type { PesoChartPoint } from './buildPesoViewModel';

export interface PeriodoPesoOpcao {
  valor: PeriodoPeso;
  label: string;
  selecionado: boolean;
}

export interface MediaPesoViewModel {
  /** `null` quando não há pesagem no período — a tela mostra "sem dados", nunca zero. */
  valor: string | null;
  variacao: string | null;
}

export interface VariacaoPesoViewModel {
  kg: string;
  percentual: string;
  aumentou: boolean;
}

export interface PesoEvolucaoViewModel {
  periodos: PeriodoPesoOpcao[];
  /** Um ponto por dia com pesagem dentro do período, em ordem cronológica. */
  chartPoints: PesoChartPoint[];
  /** Média móvel de 7 dias alinhada por índice com `chartPoints`. */
  mediaMovel: (number | null)[];
  mediaMovelAtual: string | null;
  mediaSemanal: MediaPesoViewModel;
  mediaMensal: MediaPesoViewModel;
  variacao: VariacaoPesoViewModel | null;
  semDadosNoPeriodo: boolean;
}

const CHAVE_PERIODO: Record<string, string> = {
  7: 'd7', 30: 'd30', 90: 'd90', 180: 'd180', 365: 'd365', tudo: 'tudo',
};

export function buildPesoEvolucaoViewModel(
  registros: readonly RegistroPesoPrimitives[], periodo: PeriodoPeso, hoje: Date, locale: AppLocale = 'pt-BR',
): PesoEvolucaoViewModel {
  const todos = valoresPorDia(registros);
  const noPeriodo = filtrarPeriodo(todos, periodo, hoje);
  const variacao = variacaoPeriodo(noPeriodo, todos);
  const mediaAtual = mediaMovel7Dias(todos, chaveDiaLocal(hoje));

  return {
    periodos: PERIODOS_PESO.map((valor) => ({
      valor,
      label: translate(locale, `peso.periodo.${CHAVE_PERIODO[String(valor)]}`),
      selecionado: valor === periodo,
    })),
    chartPoints: noPeriodo.map((v) => ({ pesoKg: arredondar(v.pesoKg), label: formatShortDate(diaParaData(v.dia), locale) })),
    mediaMovel: noPeriodo.map((v) => {
      const mm = mediaMovel7Dias(todos, v.dia);
      return mm === null ? null : arredondar(mm);
    }),
    mediaMovelAtual: mediaAtual === null ? null : formatKg(mediaAtual, locale),
    mediaSemanal: mediaViewModel(mediaSemanal(todos, hoje), locale),
    mediaMensal: mediaViewModel(mediaMensal(todos, hoje), locale),
    variacao: variacao === null ? null : {
      kg: formatDeltaKg(variacao.kg, locale),
      percentual: `${sinal(variacao.percentual)}${formatFixedDecimal(Math.abs(variacao.percentual), locale, 1)}%`,
      aumentou: arredondar(variacao.kg) > 0,
    },
    semDadosNoPeriodo: noPeriodo.length === 0,
  };
}

function mediaViewModel(media: MediaComVariacao, locale: AppLocale): MediaPesoViewModel {
  return {
    valor: media.media === null ? null : formatKg(media.media, locale),
    variacao: media.variacaoKg === null
      ? null
      : translate(locale, 'peso.vsAnterior', { delta: formatDeltaKg(media.variacaoKg, locale) }),
  };
}

/** Meio-dia local: a data curta não muda de dia em nenhum fuso. */
function diaParaData(dia: string): Date {
  const [ano, mes, d] = dia.split('-').map(Number);
  return new Date(ano, mes - 1, d, 12);
}

function arredondar(valor: number): number {
  return Math.round(valor * 10) / 10;
}

function formatKg(valor: number, locale: AppLocale): string {
  return `${formatFixedDecimal(valor, locale, 1)} kg`;
}

function sinal(valor: number): string {
  const arredondado = arredondar(valor);
  if (arredondado === 0) return ''; // zero é neutro — "-0,0" lia como queda
  return arredondado > 0 ? '+' : '-';
}

function formatDeltaKg(delta: number, locale: AppLocale): string {
  return `${sinal(delta)}${formatFixedDecimal(Math.abs(delta), locale, 1)} kg`;
}
