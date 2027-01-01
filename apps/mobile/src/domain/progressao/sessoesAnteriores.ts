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
 * Carga que o app propõe para a próxima série de um exercício de carga opcional, dadas as
 * cargas das séries já feitas hoje (`null` = sem carga). Na tela de um exercício, vale para o
 * campo, ao abrir e a cada série, e para as séries que o "Concluir exercício" grava. O bi-set não
 * a segue: abre pela última série de hoje ou pela carga padrão e não olha a última sessão.
 * Precedência:
 *
 * 1. o que a pessoa digitou para esta série (quem chama cuida disso);
 * 2. a carga da última série de hoje, se alguma série de hoje fugiu da sessão anterior (subiu,
 *    baixou ou tirou a carga) ou se não há sessão anterior: o app não desfaz a escolha de hoje;
 * 3. a série de mesma posição na última sessão, inclusive "sem carga"; passando do fim, a última dela;
 * 4. a carga padrão do treino; 5. nenhuma.
 *
 * A carga padrão só conta antes da primeira série, então tanto faz que registrar uma série a
 * aumente durante a sessão.
 */
export function proximaCargaOpcional(
  cargasDeHoje: readonly (number | null)[], historico: ExecucaoExercicio[], cargaPadrao: number | null,
): number | null {
  const [ultima] = sessoesAnterioresComCargaOpcional(historico, 1);
  const naUltimaSessao = (posicao: number) => ultima.series[Math.min(posicao, ultima.series.length - 1)].cargaKg;
  const feitas = cargasDeHoje.length;
  if (feitas > 0) {
    if (!ultima || cargasDeHoje.some((carga, posicao) => carga !== naUltimaSessao(posicao))) return cargasDeHoje[feitas - 1];
  }
  return ultima ? naUltimaSessao(feitas) : cargaPadrao;
}

/** Cargas das `quantas` séries que faltam: a primeira é a do campo, as demais seguem `proximaCargaOpcional`. */
export function cargasOpcionaisQueFaltam(
  quantas: number, doCampo: number | null, cargasDeHoje: readonly (number | null)[], historico: ExecucaoExercicio[],
): (number | null)[] {
  const cargas = [...cargasDeHoje];
  for (let i = 0; i < quantas; i += 1) cargas.push(i === 0 ? doCampo : proximaCargaOpcional(cargas, historico, null));
  return cargas.slice(cargasDeHoje.length);
}

/** Repetições com que abrir o seletor: as da série de mesma posição na última sessão. */
export function repsDeReferencia(historico: ExecucaoExercicio[], posicao: number): number | null {
  const [ultima] = sessoesAnterioresDoExercicio(historico, 1);
  if (!ultima || ultima.series.length === 0) return null;
  return ultima.series[Math.min(Math.max(0, posicao), ultima.series.length - 1)].repeticoes;
}
