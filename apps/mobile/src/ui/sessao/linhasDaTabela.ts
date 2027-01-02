/** As linhas da tabela "última vez × hoje", já com os textos; sem React nem E/S. */
import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';
import {
  type SerieComCargaOpcional, sessoesAnterioresComCargaOpcional, sessoesAnterioresDoExercicio,
} from '../../domain/progressao/sessoesAnteriores';
import { formatCarga } from '../shared/degrauFormatters';
import type { AppLocale } from '../shared/i18n/core';
import { translate } from '../shared/i18n/core';

import type { DetalheDaLinha, EstadoDaLinha } from './components/LinhaDeSerie';
import { buildProgressaoExercicioViewModel } from './presenters/buildProgressaoExercicioViewModel';
import { buildUltimaSessaoViewModel, textoDaSerieComCargaOpcional } from './presenters/buildUltimaSessaoViewModel';
import { formatSerieMetric } from './presenters/segmentosPresentation';
import { type TipoDeRegistro, validarSerie, type ValoresDigitados } from './formularioDaSerie';

export interface EntradaDasLinhas {
  series: readonly SerieComSegmentos[];
  /** Séries prescritas; sem meta não há linhas futuras. */
  meta: number | null;
  /** Sessões anteriores deste exercício; `null` enquanto não carregou. */
  historico: ExecucaoExercicio[] | null;
  tipo: TipoDeRegistro;
  cargaOpcional: boolean;
  /** Exercício concluído: só as feitas, sem edição. */
  realizado: boolean;
  editandoId: string | null;
  locale: AppLocale;
  /** O que está no formulário da próxima série, para a linha atual fechada. */
  valoresDaAtual?: ValoresDigitados;
}

export interface LinhaDaTabela {
  chave: string;
  numero: number;
  estado: Extract<EstadoDaLinha, 'feita' | 'editando' | 'atual' | 'futura'>;
  formato: 'aberto' | 'colunas';
  /** Só nas séries já gravadas. */
  serie?: SerieComSegmentos;
  anterior: string | null;
  hoje: string | null;
  detalhe?: DetalheDaLinha;
}

type Medida = SerieComCargaOpcional & { distanciaMetros?: number | null; intensidade?: number | null };

const usaCarga = (tipo: TipoDeRegistro, cargaOpcional: boolean): boolean =>
  !cargaOpcional && tipo !== 'reps_only' && tipo !== 'hold' && tipo !== 'cardio';

function textoDaMedida(medida: Medida, { tipo, cargaOpcional, locale }: EntradaDasLinhas): string | null {
  if (cargaOpcional) return textoDaSerieComCargaOpcional({ ...medida, cargaKg: medida.cargaKg || null }, locale);
  const texto = formatSerieMetric(
    { ...medida, distanciaMetros: medida.distanciaMetros ?? null, intensidade: medida.intensidade ?? null }, tipo, locale,
  );
  return texto === '-' ? null : texto;
}

/** A última sessão, série a série. O histórico não traz cardio, então ele fica sem "última vez". */
function ultimaVez(entrada: EntradaDasLinhas): (string | null)[] {
  const { historico, tipo, cargaOpcional } = entrada;
  if (!historico) return [];
  const [ultima] = usaCarga(tipo, cargaOpcional)
    ? sessoesAnterioresDoExercicio(historico, 1).map((s) => s.series.map((serie) => ({ ...serie, duracaoSegundos: null })))
    : sessoesAnterioresComCargaOpcional(historico, 1).map((s) => s.series);
  return (ultima ?? []).map((medida) => textoDaMedida(medida, entrada));
}

/** Recorde e comparação só existem em carga × repetições com o histórico carregado. */
function conquistas({ series, historico, tipo, cargaOpcional, locale }: EntradaDasLinhas) {
  if (!historico || !usaCarga(tipo, cargaOpcional)) return { recordes: new Set<string>(), comparacoes: undefined };
  const lista = [...series];
  return {
    recordes: new Set(buildProgressaoExercicioViewModel(lista, historico, locale).prs.map((pr) => pr.serieId)),
    comparacoes: buildUltimaSessaoViewModel(lista, historico, locale)?.comparacoes,
  };
}

const degrausDe = (serie: SerieComSegmentos, locale: AppLocale): string[] =>
  [...(serie.segmentos ?? [])]
    .sort((a, b) => a.ordem - b.ordem)
    .map((s) => (s.cargaKg != null && s.repeticoes != null ? `${formatCarga(s.cargaKg, locale)} kg × ${s.repeticoes}` : '-'));

function linhasFeitas(entrada: EntradaDasLinhas, series: SerieComSegmentos[], anteriores: (string | null)[]): LinhaDaTabela[] {
  const { realizado, editandoId, locale } = entrada;
  const { recordes, comparacoes } = conquistas(entrada);
  // A comparação é pela posição entre as séries válidas.
  let validas = 0;
  return series.map((serie, i) => {
    const anterior = serie.tipoSerie === 'valida' ? anteriores[validas++] ?? null : null;
    const editando = !realizado && serie.id === editandoId;
    const tendencia = comparacoes?.get(serie.id)?.tendencia;
    return {
      chave: serie.id,
      numero: i + 1,
      estado: editando ? 'editando' : 'feita',
      formato: editando ? 'aberto' : 'colunas',
      serie,
      anterior,
      hoje: textoDaMedida(serie, entrada),
      detalhe: {
        recorde: recordes.has(serie.id),
        comparacao: tendencia ? { tendencia, texto: translate(locale, `linhaDaSerie.tendencia.${tendencia}`) } : undefined,
        observacao: serie.observacao,
        degraus: degrausDe(serie, locale),
      },
    };
  });
}

function textoDaProposta(entrada: EntradaDasLinhas): string | null {
  const { tipo, cargaOpcional, valoresDaAtual } = entrada;
  if (!valoresDaAtual) return null;
  const validacao = validarSerie(tipo, cargaOpcional, valoresDaAtual);
  if (!validacao.ok) return null;
  const { cargaKg = null, repeticoes = null, duracaoSegundos = null, distanciaMetros, intensidade } = validacao.valores;
  return textoDaMedida({ cargaKg, repeticoes, duracaoSegundos, distanciaMetros, intensidade }, entrada);
}

/** A próxima série (aberta, salvo com outra em edição) e as que faltam até a meta. */
function linhasPorFazer(entrada: EntradaDasLinhas, series: SerieComSegmentos[], anteriores: (string | null)[]): LinhaDaTabela[] {
  const { meta, editandoId } = entrada;
  const editando = series.some((s) => s.id === editandoId);
  const validas = series.filter((s) => s.tipoSerie === 'valida').length;
  // Registrar além da meta continua possível: a atual existe sempre.
  const quantas = Math.max(1, (meta ?? 0) - series.length);
  return Array.from({ length: quantas }, (_, i) => {
    const numero = series.length + i + 1;
    const atual = i === 0;
    return {
      chave: `serie-${numero}`,
      numero,
      estado: atual ? 'atual' : 'futura',
      formato: atual && !editando ? 'aberto' : 'colunas',
      anterior: anteriores[validas + i] ?? null,
      hoje: atual ? textoDaProposta(entrada) : null,
    };
  });
}

export function montarLinhas(entrada: EntradaDasLinhas): LinhaDaTabela[] {
  const series = [...entrada.series].sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  const anteriores = ultimaVez(entrada);
  const feitas = linhasFeitas(entrada, series, anteriores);
  return entrada.realizado ? feitas : [...feitas, ...linhasPorFazer(entrada, series, anteriores)];
}
