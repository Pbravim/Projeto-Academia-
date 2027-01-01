import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { calcularEstimativa1rm } from '../../../shared/utils/estimativa1rm';
import { formatSerieMetric } from '../../sessao/presenters/segmentosPresentation';
import {
  buildSessionTableRows,
  type SessionTableRowVM,
  type SessionTableSetVM,
} from '../../shared/components/sessionSeriesTableModel';
import type { AppLocale } from '../../shared/i18n';
import { translate } from '../../shared/i18n/core';
import { formatFullDate, formatShortDate } from '../../shared/i18n/formatters';
import type { LineChartPoint } from '../../shared/LineChart';

import { buildHistoricoProgressaoViewModel, type HistoricoProgressaoViewModel } from './buildHistoricoProgressaoViewModel';

export interface PlateauInfo {
  sessoes: number;
  mensagem: string;
}

export interface HistoricoExercicioViewModel {
  progressao?: HistoricoProgressaoViewModel;
  exercicioNome: string;
  sessionRows: SessionTableRowVM[];
  emptyStateMessage: string | null;
  rm1ChartPoints: LineChartPoint[];
  plateau: PlateauInfo | null;
}

const CHART_MAX = 14;
const SESSOES_PLATEAU = 4;
const MELHORA_MINIMA_KG = 1.0;

export function buildHistoricoExercicioViewModel(
  exercicioNome: string,
  execucoes: ExecucaoExercicio[],
  locale: AppLocale = 'pt-BR'
): HistoricoExercicioViewModel {
  if (execucoes.length === 0) {
    return {
      exercicioNome,
      sessionRows: [],
      emptyStateMessage: translate(locale, 'historico.emptyStateMessage'),
      rm1ChartPoints: [],
      plateau: null,
    };
  }

  const rm1ChartPoints: LineChartPoint[] = execucoes
    .slice(0, CHART_MAX)
    .reverse()
    .map((ex) => ({
      value: parseFloat(melhorRm1Valido(ex).toFixed(1)),
      label: formatShortDate(ex.dataExecucao, locale),
    }))
    .filter((p) => p.value > 0);

  const sessionRows = buildSessionTableRows(
    execucoes.map((ex, i) => ({
      id: `${ex.sessaoTreinoId}-${i}`,
      dateLabel: formatFullDate(ex.dataExecucao, locale),
      subLabel: buildSubstituiuLabel(ex, locale),
      sets: [...ex.series]
        .sort((a, b) => a.ordem - b.ordem)
        .map((s) => ({
          cargaKg: s.cargaKg,
          repeticoes: s.repeticoes,
          muted: s.tipoSerie !== 'valida',
          segmentos: s.segmentos
            ?.slice()
            .sort((a, b) => a.ordem - b.ordem)
            .map((seg) => ({ cargaKg: seg.cargaKg, repeticoes: seg.repeticoes })),
        })),
    })),
    locale,
  ).map((row, i) => comSeriesSoExibicao(row, execucoes[i], locale));

  return {
    exercicioNome,
    sessionRows,
    progressao: buildHistoricoProgressaoViewModel(execucoes, locale),
    emptyStateMessage: null,
    rm1ChartPoints,
    plateau: detectarPlateau(execucoes, locale),
  };
}

/**
 * Intercala, na ordem em que foram feitas, as séries que ficam fora das contas.
 * Entram só como texto (e na contagem de séries): volume, 1RM e melhor série
 * já saíram de `buildSessionTableRows`, que não as recebe.
 */
function comSeriesSoExibicao(row: SessionTableRowVM, execucao: ExecucaoExercicio, locale: AppLocale): SessionTableRowVM {
  const extras = execucao.seriesSoExibicao;
  if (!extras) return row;

  const comCarga = [...execucao.series].sort((a, b) => a.ordem - b.ordem);
  const chips: { ordem: number; set: SessionTableSetVM }[] = [
    ...row.sets.map((set, i) => ({ ordem: comCarga[i].ordem, set })),
    ...extras.map((s) => ({
      ordem: s.ordem,
      set: {
        cargaLabel: '',
        repsLabel: '',
        isBest: false,
        muted: s.tipoSerie !== 'valida',
        // A tabela mostra este texto no lugar de "kg × reps".
        degrausLabel: formatSerieMetric(
          { ...s, distanciaMetros: null, intensidade: null },
          s.repeticoes === null ? 'hold' : 'reps_only',
          locale,
        ),
      },
    })),
  ];
  const validas = [...execucao.series, ...extras].filter((s) => s.tipoSerie === 'valida').length;

  return {
    ...row,
    sets: chips.sort((a, b) => a.ordem - b.ordem).map((chip) => chip.set),
    setsCountLabel: validas > 0 ? translate(locale, 'common.seriesCount', { count: validas }) : null,
  };
}

function melhorRm1Valido(ex: ExecucaoExercicio): number {
  return ex.series
    .filter((s) => s.tipoSerie === 'valida')
    .reduce((max, s) => Math.max(max, calcularEstimativa1rm(s.cargaKg, s.repeticoes)), 0);
}

function detectarPlateau(execucoes: ExecucaoExercicio[], locale: AppLocale): PlateauInfo | null {
  const comValidas = execucoes.filter((ex) =>
    ex.series.some((s) => s.tipoSerie === 'valida')
  );

  if (comValidas.length < SESSOES_PLATEAU) return null;

  const ultimas = comValidas.slice(0, SESSOES_PLATEAU);
  const rm1s = ultimas.map(melhorRm1Valido);

  const maxNaJanela = Math.max(...rm1s);
  const rm1MaisAntigo = rm1s[SESSOES_PLATEAU - 1];

  if (maxNaJanela - rm1MaisAntigo < MELHORA_MINIMA_KG) {
    return {
      sessoes: SESSOES_PLATEAU,
      mensagem: translate(locale, 'historico.plateauMensagem', { count: SESSOES_PLATEAU }),
    };
  }

  return null;
}

const MOTIVO_KEYS: Record<string, string> = {
  equipamento_indisponivel: 'historico.motivoLabel.equipamentoIndisponivel',
  variacao: 'historico.motivoLabel.variacao',
};

function buildSubstituiuLabel(execucao: ExecucaoExercicio, locale: AppLocale): string | null {
  if (!execucao.substituiuExercicio) return null;
  const { nomeOriginal, motivo } = execucao.substituiuExercicio;
  const motivoKey = motivo ? MOTIVO_KEYS[motivo] : undefined;
  const motivoLabel = motivoKey ? translate(locale, motivoKey) : motivo;
  const motivoTexto = motivo ? ` · ${motivoLabel}` : '';
  return translate(locale, 'historico.substituiuLabel', { nome: nomeOriginal, motivo: motivoTexto });
}
