import type { ExercicioEvolucao } from '../../../domain/dashboard/repositories/DashboardRepository';
import { serieDeTopo, type VariacaoDeTopo, variacaoDeTopo } from '../../../domain/progressao/serieDeTopo';
import { normalizeText } from '../../../shared/utils/normalizeText';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupLabel } from '../../exercises/muscleGroupLabel';
import type { AppLocale } from '../../shared/i18n/core';
import { translate } from '../../shared/i18n/core';
import { formatNumber, formatShortDate } from '../../shared/i18n/formatters';

export interface VariacaoExibida {
  direcao: 'subiu' | 'caiu' | 'igual';
  texto: string;
}

export interface ExercicioEvolucaoItem {
  exercicioId: string;
  /** Nome como está gravado, para abrir a tela do exercício. */
  nome: string;
  nomeExibido: string;
  /** Nome e grupo normalizados, para a busca. */
  busca: string;
  grupo: string;
  /** Série mais pesada da última sessão: "25 kg × 6". */
  ultimaSerie: string;
  ultimaData: string;
  /** Contra a série mais pesada da sessão anterior; ausente quando só há uma sessão. */
  variacao: VariacaoExibida | null;
  /** Carga da série de topo de cada sessão, da mais antiga para a mais recente. */
  cargas: number[];
  ordemRecente: number;
}

export function textoDaSerie(serie: { cargaKg: number; repeticoes: number }, locale: AppLocale): string {
  return `${formatNumber(serie.cargaKg, locale)} kg × ${serie.repeticoes}`;
}

export function textoDaVariacao(variacao: VariacaoDeTopo, locale: AppLocale): VariacaoExibida {
  if (variacao.tipo === 'igual') return { direcao: 'igual', texto: translate(locale, 'dashboard.exercicios.igual') };
  const direcao = variacao.valor > 0 ? 'subiu' : 'caiu';
  const seta = variacao.valor > 0 ? '↑' : '↓';
  const valor = formatNumber(Math.abs(variacao.valor), locale);
  return {
    direcao,
    texto: variacao.tipo === 'carga'
      ? `${seta} ${valor} kg`
      : `${seta} ${translate(locale, Math.abs(variacao.valor) === 1 ? 'dashboard.exercicios.rep' : 'dashboard.exercicios.reps', { count: valor })}`,
  };
}

/** Uma linha por exercício já treinado, do treinado mais recentemente para o mais antigo. */
export function buildExerciciosEvolucaoViewModel(exercicios: ExercicioEvolucao[], locale: AppLocale): ExercicioEvolucaoItem[] {
  const itens: ExercicioEvolucaoItem[] = [];
  for (const exercicio of exercicios) {
    // As sessões chegam da mais recente para a mais antiga.
    const todos = exercicio.sessoes
      .map((sessao) => ({ data: sessao.dataHoraInicio, topo: serieDeTopo(sessao.series) }))
      .filter((s): s is { data: string; topo: NonNullable<ReturnType<typeof serieDeTopo>> } => s.topo !== null);
    // Sessão só com 0 kg não entra na comparação quando o exercício já teve carga
    // (mesma regra de `sessoesAnterioresDoExercicio`); peso corporal puro vale inteiro.
    const topos = todos.some((s) => s.topo.cargaKg > 0) ? todos.filter((s) => s.topo.cargaKg > 0) : todos;
    const [ultima, anterior] = topos;
    if (!ultima) continue;
    const grupo = muscleGroupLabel(exercicio.groupMuscle, locale);
    const nomeExibido = exerciseNameLabel(exercicio.exercicioNome);
    itens.push({
      exercicioId: exercicio.exercicioId,
      nome: exercicio.exercicioNome,
      nomeExibido,
      busca: normalizeText(`${nomeExibido} ${grupo}`),
      grupo,
      ultimaSerie: textoDaSerie(ultima.topo, locale),
      ultimaData: formatShortDate(ultima.data, locale),
      variacao: anterior ? textoDaVariacao(variacaoDeTopo(ultima.topo, anterior.topo), locale) : null,
      cargas: topos.map((s) => s.topo.cargaKg).reverse(),
      ordemRecente: Date.parse(ultima.data) || 0,
    });
  }
  return itens.sort((a, b) => b.ordemRecente - a.ordemRecente || a.nomeExibido.localeCompare(b.nomeExibido, locale));
}
