import type { ExecucaoExercicio } from '../historico/repositories/HistoricoRepository';

import { calcularE1RM } from './calcularE1RM';
import { ehSerieForcaValida } from './personalRecords';

export interface SerieFeita {
  cargaKg: number;
  repeticoes: number;
}

export interface SessaoAnterior {
  sessaoTreinoId: string;
  dataExecucao: string;
  series: SerieFeita[];
}

export type Tendencia = 'acima' | 'igual' | 'abaixo';

/**
 * Sessões anteriores em que o exercício teve série válida, da mais recente para a
 * mais antiga, cada uma com as séries na ordem em que foram feitas. O mesmo
 * exercício repetido numa sessão conta como uma sessão só, sem série duplicada.
 */
export function sessoesAnterioresDoExercicio(historico: ExecucaoExercicio[], limite: number): SessaoAnterior[] {
  const sessoes = new Map<string, { dataExecucao: string; series: Map<string, ExecucaoExercicio['series'][number]> }>();
  for (const execucao of historico) {
    if (!Number.isFinite(Date.parse(execucao.dataExecucao))) continue;
    const sessao = sessoes.get(execucao.sessaoTreinoId) ?? { dataExecucao: execucao.dataExecucao, series: new Map() };
    for (const serie of execucao.series) sessao.series.set(serie.id, serie);
    sessoes.set(execucao.sessaoTreinoId, sessao);
  }

  const comSerieValida = [...sessoes.entries()]
    .map(([sessaoTreinoId, sessao]) => ({
      sessaoTreinoId,
      dataExecucao: sessao.dataExecucao,
      series: [...sessao.series.values()]
        .filter(ehSerieForcaValida)
        .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id))
        .map((serie) => ({ cargaKg: serie.cargaKg, repeticoes: serie.repeticoes })),
    }))
    .filter((sessao) => sessao.series.length > 0);

  // Sessão registrada só com 0 kg não serve de referência a superar quando o
  // exercício já teve carga; se nunca teve (peso corporal), todas valem.
  const temCarga = (sessao: SessaoAnterior) => sessao.series.some((serie) => serie.cargaKg > 0);
  const referencias = comSerieValida.some(temCarga) ? comSerieValida.filter(temCarga) : comSerieValida;

  return referencias
    .sort((a, b) => Date.parse(b.dataExecucao) - Date.parse(a.dataExecucao)
      || b.sessaoTreinoId.localeCompare(a.sessaoTreinoId))
    .slice(0, limite);
}

export interface SerieComCargaOpcional {
  /** Nula quando a série foi feita sem carga. */
  cargaKg: number | null;
  repeticoes: number | null;
  duracaoSegundos: number | null;
}

/**
 * O mesmo que `sessoesAnterioresDoExercicio` para exercício de carga opcional (#292):
 * a série sem carga também é treino feito, então conta e não cede a vez a uma sessão
 * mais antiga com carga.
 */
export function sessoesAnterioresComCargaOpcional(
  historico: ExecucaoExercicio[], limite: number,
): { sessaoTreinoId: string; dataExecucao: string; series: SerieComCargaOpcional[] }[] {
  const sessoes = new Map<string, { dataExecucao: string; series: Map<string, SerieComCargaOpcional & { ordem: number }> }>();
  for (const execucao of historico) {
    if (!Number.isFinite(Date.parse(execucao.dataExecucao))) continue;
    const sessao = sessoes.get(execucao.sessaoTreinoId) ?? { dataExecucao: execucao.dataExecucao, series: new Map() };
    const todas = [
      ...execucao.series.map((serie) => ({ ...serie, duracaoSegundos: null })),
      ...(execucao.seriesSoExibicao ?? []),
    ];
    for (const { id, tipoSerie, ordem, cargaKg, repeticoes, duracaoSegundos } of todas) {
      if (tipoSerie === 'valida') sessao.series.set(id, { ordem, cargaKg: cargaKg || null, repeticoes, duracaoSegundos });
    }
    sessoes.set(execucao.sessaoTreinoId, sessao);
  }

  return [...sessoes.entries()]
    .filter(([, sessao]) => sessao.series.size > 0)
    .map(([sessaoTreinoId, sessao]) => ({
      sessaoTreinoId,
      dataExecucao: sessao.dataExecucao,
      series: [...sessao.series.entries()]
        .sort(([idA, a], [idB, b]) => a.ordem - b.ordem || idA.localeCompare(idB))
        .map(([, { cargaKg, repeticoes, duracaoSegundos }]) => ({ cargaKg, repeticoes, duracaoSegundos })),
    }))
    .sort((a, b) => Date.parse(b.dataExecucao) - Date.parse(a.dataExecucao)
      || b.sessaoTreinoId.localeCompare(a.sessaoTreinoId))
    .slice(0, limite);
}

/**
 * Compara a série de hoje com a da mesma posição na última sessão. Mais carga com
 * as mesmas repetições (ou mais) é evolução, e o contrário é queda; quando uma
 * sobe e a outra desce, decide a força estimada (e1RM).
 */
export function compararSerie(atual: SerieFeita, anterior: SerieFeita): Tendencia {
  const carga = Math.sign(atual.cargaKg - anterior.cargaKg);
  const reps = Math.sign(atual.repeticoes - anterior.repeticoes);
  if (carga === 0 && reps === 0) return 'igual';
  if (carga >= 0 && reps >= 0) return 'acima';
  if (carga <= 0 && reps <= 0) return 'abaixo';

  const diferenca = calcularE1RM(atual.cargaKg, atual.repeticoes) - calcularE1RM(anterior.cargaKg, anterior.repeticoes);
  if (Math.abs(diferenca) < 0.05) return 'igual';
  return diferenca > 0 ? 'acima' : 'abaixo';
}

/**
 * Carga com que abrir o seletor: a da série de mesma posição na última sessão
 * (ou a da última série dela, se hoje já passou do número de séries de então).
 */
export function cargaDeReferencia(historico: ExecucaoExercicio[], posicao: number): number | null {
  const [ultima] = sessoesAnterioresDoExercicio(historico, 1);
  if (!ultima || ultima.series.length === 0) return null;
  return ultima.series[Math.min(Math.max(0, posicao), ultima.series.length - 1)].cargaKg;
}

/**
 * Carga com que abrir o campo de carga opcional: a da série de mesma posição na última
 * sessão. `null` = essa série foi sem carga; `undefined` = não há sessão anterior.
 */
export function cargaOpcionalDeReferencia(historico: ExecucaoExercicio[], posicao: number): number | null | undefined {
  const [ultima] = sessoesAnterioresComCargaOpcional(historico, 1);
  return ultima?.series[Math.min(Math.max(0, posicao), ultima.series.length - 1)].cargaKg;
}

/** Repetições com que abrir o seletor: as da série de mesma posição na última sessão. */
export function repsDeReferencia(historico: ExecucaoExercicio[], posicao: number): number | null {
  const [ultima] = sessoesAnterioresDoExercicio(historico, 1);
  if (!ultima || ultima.series.length === 0) return null;
  return ultima.series[Math.min(Math.max(0, posicao), ultima.series.length - 1)].repeticoes;
}
