import type { RegistroPesoPrimitives } from './entities/RegistroPeso';

/** Valor de um dia LOCAL do aparelho: a média das pesagens daquele dia. */
export interface ValorDia {
  /** `YYYY-MM-DD` no fuso do aparelho. */
  dia: string;
  pesoKg: number;
}

export type PeriodoPeso = 7 | 30 | 90 | 180 | 365 | 'tudo';
export const PERIODOS_PESO: readonly PeriodoPeso[] = [7, 30, 90, 180, 365, 'tudo'];
export const PERIODO_PESO_PADRAO: PeriodoPeso = 30;

export interface MediaComVariacao {
  /** Média do período corrente; `null` sem pesagem nele. */
  media: number | null;
  /** Diferença contra a média do período anterior; `null` se algum dos dois não tem dado. */
  variacaoKg: number | null;
}

export interface VariacaoPeso {
  kg: number;
  percentual: number;
}

const JANELA_MEDIA_MOVEL = 7;
const MINIMO_DIAS_MEDIA_MOVEL = 3;

export function chaveDiaLocal(data: Date): string {
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mes}-${dia}`;
}

/** Início (00:00 local) do dia `YYYY-MM-DD`. */
export function dataDoDia(dia: string): Date {
  const [ano, mes, d] = dia.split('-').map(Number);
  return new Date(ano, mes - 1, d);
}

/** Soma dias de calendário (negativo volta), imune a horário de verão por usar meio-dia. */
export function somarDias(dia: string, dias: number): string {
  const data = dataDoDia(dia);
  data.setHours(12);
  data.setDate(data.getDate() + dias);
  return chaveDiaLocal(data);
}

function media(valores: number[]): number | null {
  if (valores.length === 0) return null;
  return valores.reduce((soma, v) => soma + v, 0) / valores.length;
}

/** Agrupa pelo dia local e tira a média do dia. Devolve em ordem cronológica. */
export function valoresPorDia(registros: readonly RegistroPesoPrimitives[]): ValorDia[] {
  const porDia = new Map<string, number[]>();
  for (const registro of registros) {
    const dia = chaveDiaLocal(new Date(registro.dataRegistro));
    const lista = porDia.get(dia);
    if (lista) lista.push(registro.pesoKg);
    else porDia.set(dia, [registro.pesoKg]);
  }
  return [...porDia.entries()]
    .map(([dia, pesos]) => ({ dia, pesoKg: media(pesos) as number }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

function mediaEntre(valores: readonly ValorDia[], inicio: string, fim: string): { media: number | null; dias: number } {
  const pesos = valores.filter((v) => v.dia >= inicio && v.dia <= fim).map((v) => v.pesoKg);
  return { media: media(pesos), dias: pesos.length };
}

/**
 * Média dos 7 dias de calendário que terminam em `dia`. Dia sem pesagem não entra na conta
 * (nunca vale zero); com menos de 3 dias com dado na janela não há média.
 */
export function mediaMovel7Dias(valores: readonly ValorDia[], dia: string): number | null {
  const janela = mediaEntre(valores, somarDias(dia, -(JANELA_MEDIA_MOVEL - 1)), dia);
  return janela.dias >= MINIMO_DIAS_MEDIA_MOVEL ? janela.media : null;
}

/** Recorta os valores do período que termina em `hoje`; `'tudo'` devolve todos. */
export function filtrarPeriodo(valores: readonly ValorDia[], periodo: PeriodoPeso, hoje: Date): ValorDia[] {
  if (periodo === 'tudo') return [...valores];
  const fim = chaveDiaLocal(hoje);
  const inicio = somarDias(fim, -(periodo - 1));
  return valores.filter((v) => v.dia >= inicio && v.dia <= fim);
}

function comVariacao(valores: readonly ValorDia[], atual: [string, string], anterior: [string, string]): MediaComVariacao {
  const mediaAtual = mediaEntre(valores, atual[0], atual[1]).media;
  const mediaAnterior = mediaEntre(valores, anterior[0], anterior[1]).media;
  return {
    media: mediaAtual,
    variacaoKg: mediaAtual !== null && mediaAnterior !== null ? mediaAtual - mediaAnterior : null,
  };
}

/** Semana de segunda a domingo que contém `hoje`, contra a semana anterior. */
export function mediaSemanal(valores: readonly ValorDia[], hoje: Date): MediaComVariacao {
  const diaHoje = chaveDiaLocal(hoje);
  const desdeSegunda = (hoje.getDay() + 6) % 7;
  const segunda = somarDias(diaHoje, -desdeSegunda);
  return comVariacao(valores, [segunda, somarDias(segunda, 6)], [somarDias(segunda, -7), somarDias(segunda, -1)]);
}

/** Mês de calendário que contém `hoje`, contra o mês anterior. */
export function mediaMensal(valores: readonly ValorDia[], hoje: Date): MediaComVariacao {
  const inicio = chaveDiaLocal(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const fim = chaveDiaLocal(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0));
  const inicioAnterior = chaveDiaLocal(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));
  return comVariacao(valores, [inicio, fim], [inicioAnterior, somarDias(inicio, -1)]);
}

/**
 * Variação entre as pontas do período: pela média móvel quando as duas pontas têm, senão pelo
 * primeiro e último valor do dia. `todos` dá a janela anterior ao período para a média móvel
 * da primeira ponta. Com um só dia no período não há variação.
 */
export function variacaoPeriodo(noPeriodo: readonly ValorDia[], todos: readonly ValorDia[]): VariacaoPeso | null {
  if (noPeriodo.length < 2) return null;
  const primeiro = noPeriodo[0];
  const ultimo = noPeriodo[noPeriodo.length - 1];
  const mmInicio = mediaMovel7Dias(todos, primeiro.dia);
  const mmFim = mediaMovel7Dias(todos, ultimo.dia);
  const [de, para] = mmInicio !== null && mmFim !== null ? [mmInicio, mmFim] : [primeiro.pesoKg, ultimo.pesoKg];
  return { kg: para - de, percentual: ((para - de) / de) * 100 };
}

/**
 * Período com que abrir o gráfico: o padrão, ou o primeiro maior que tenha
 * alguma pesagem — para não abrir em "nenhuma pesagem neste período" quando há peso
 * cadastrado mais atrás.
 */
export function periodoInicialComDados(valores: readonly ValorDia[], hoje: Date): PeriodoPeso {
  const aPartirDoPadrao = PERIODOS_PESO.slice(PERIODOS_PESO.indexOf(PERIODO_PESO_PADRAO));
  return aPartirDoPadrao.find((periodo) => filtrarPeriodo(valores, periodo, hoje).length > 0) ?? PERIODO_PESO_PADRAO;
}
