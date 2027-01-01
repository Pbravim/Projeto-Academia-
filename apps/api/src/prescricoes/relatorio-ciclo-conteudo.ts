import type {
  AderenciaRelatorioCiclo, ConteudoRelatorioCiclo, EstadoRelatorioCiclo, PontoMedidaRelatorioCiclo,
} from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

import { objetivosDoBloco } from './plano-prescrito-conteudo';

export const estadosDoRelatorio: readonly EstadoRelatorioCiclo[] = ['nao-iniciado', 'em-andamento', 'encerrado'];
/** Maior número de semana aceito (20 anos). */
export const MAXIMO_SEMANAS_DO_RELATORIO = 1040;
/** Quantas semanas cabem na lista (10 anos): com o resto do relatório, fica abaixo do limite do corpo da requisição. */
export const MAXIMO_SEMANAS_LISTADAS = 520;
export const MAXIMO_BLOCOS_DO_RELATORIO = 100;
export const MAXIMO_GRUPOS_DO_RELATORIO = 60;
export const MAXIMO_CARGAS_DO_RELATORIO = 300;
export const MAXIMO_MEDIDAS_DO_RELATORIO = 40;
export const MAXIMO_CONTAGEM = 1_000_000;
/** O app do aluno não limita o que ele digita; os tetos só barram o absurdo. */
export const MAXIMO_CARGA_KG = 9999;
export const MAXIMO_MEDIDA = 9999;
export const MAXIMO_NOME = 255;
/** `peso`, `gordura`, `circ.<região>` ou `dobra.<local>`: as chaves que o app do aluno usa. */
export const chaveDeMedida = /^(?:peso|gordura|(?:circ|dobra)\.[a-z_]{1,30})$/;

/** Caractere nulo ou metade solta de um par (emoji cortado): o `jsonb` do Postgres recusa. */
export const naoGuardavel = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const dataCalendario = /^(\d{4})-(\d{2})-(\d{2})$/;

function recusar(campo: string): never {
  throw new BadRequestException(`Relatório inválido: ${campo}.`);
}

function objeto(valor: unknown, campo: string): Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) recusar(campo);
  return valor as Record<string, unknown>;
}

function lista(valor: unknown, campo: string, maximo: number): unknown[] {
  if (!Array.isArray(valor) || valor.length > maximo) recusar(campo);
  return valor;
}

function inteiro(valor: unknown, campo: string, minimo = 0, maximo = MAXIMO_CONTAGEM): number {
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < minimo || valor > maximo) recusar(campo);
  return valor;
}

function numero(valor: unknown, campo: string, maximo: number): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > maximo) recusar(campo);
  return valor;
}

function texto(valor: unknown, campo: string, maximo: number): string {
  const aparado = typeof valor === 'string' ? valor.trim() : '';
  // Conta caracteres como o DTO (um emoji vale um) e recusa o que o banco não guarda em JSON.
  if (!aparado || [...aparado].length > maximo || naoGuardavel.test(aparado)) recusar(campo);
  return aparado;
}

function booleano(valor: unknown, campo: string): boolean {
  if (typeof valor !== 'boolean') recusar(campo);
  return valor;
}

function data(valor: unknown, campo: string): string {
  const partes = typeof valor === 'string' ? dataCalendario.exec(valor) : null;
  if (!partes) recusar(campo);
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const real = new Date(Date.UTC(ano, mes - 1, dia));
  if (ano < 2000 || real.getUTCFullYear() !== ano || real.getUTCMonth() !== mes - 1 || real.getUTCDate() !== dia) recusar(campo);
  return valor as string;
}

const nulo = <T>(valor: unknown, ler: (valor: unknown) => T): T | null => (valor === null || valor === undefined ? null : ler(valor));

function aderencia(valor: Record<string, unknown>, campo: string): AderenciaRelatorioCiclo {
  const previstos = inteiro(valor.previstos, `${campo}.previstos`);
  const cumpridos = inteiro(valor.cumpridos, `${campo}.cumpridos`);
  if (cumpridos > previstos) recusar(`${campo}.cumpridos`);
  return {
    feitos: inteiro(valor.feitos, `${campo}.feitos`), previstos, cumpridos,
    percentual: nulo(valor.percentual, (p) => inteiro(p, `${campo}.percentual`, 0, 100)),
  };
}

function ponto(valor: unknown, campo: string): PontoMedidaRelatorioCiclo {
  const lido = objeto(valor, campo);
  return { valor: numero(lido.valor, `${campo}.valor`, MAXIMO_MEDIDA), data: data(lido.data, `${campo}.data`) };
}

/**
 * Confere e copia, campo a campo, o relatório que o aparelho do aluno enviou. É a autoridade da
 * entrada: o DTO descreve o formato, mas deixa passar lista dentro de lista. O que não é conhecido
 * não é copiado. Recusa com 400 dizendo o campo.
 */
export function conteudoDoRelatorio(entrada: unknown): ConteudoRelatorioCiclo {
  const r = objeto(entrada, 'corpo');
  if (!estadosDoRelatorio.includes(r.estado as EstadoRelatorioCiclo)) recusar('estado');
  const inicio = data(r.inicio, 'inicio');
  const fim = nulo(r.fim, (v) => data(v, 'fim'));
  const ate = data(r.ate, 'ate');
  if ((fim !== null && fim < inicio) || ate < inicio) recusar('datas');

  const semanas = lista(r.semanas, 'semanas', MAXIMO_SEMANAS_LISTADAS).map((item, i) => {
    const s = objeto(item, `semanas[${i}]`);
    return { numero: inteiro(s.numero, `semanas[${i}].numero`, 1, MAXIMO_SEMANAS_DO_RELATORIO), parcial: booleano(s.parcial, `semanas[${i}].parcial`), ...aderencia(s, `semanas[${i}]`) };
  });
  if (new Set(semanas.map((s) => s.numero)).size !== semanas.length) recusar('semanas');

  const blocos = lista(r.blocos, 'blocos', MAXIMO_BLOCOS_DO_RELATORIO).map((item, i) => {
    const b = objeto(item, `blocos[${i}]`);
    if (!objetivosDoBloco.includes(b.objetivo as never)) recusar(`blocos[${i}].objetivo`);
    return {
      nome: texto(b.nome, `blocos[${i}].nome`, MAXIMO_NOME), objetivo: b.objetivo as (typeof objetivosDoBloco)[number],
      semanaInicial: inteiro(b.semanaInicial, `blocos[${i}].semanaInicial`, 1, MAXIMO_SEMANAS_DO_RELATORIO),
      semanaFinal: nulo(b.semanaFinal, (v) => inteiro(v, `blocos[${i}].semanaFinal`, 1, MAXIMO_SEMANAS_DO_RELATORIO)),
      series: inteiro(b.series, `blocos[${i}].series`), futuro: booleano(b.futuro, `blocos[${i}].futuro`),
      ...aderencia(b, `blocos[${i}]`),
    };
  });

  const volume = lista(r.volume, 'volume', MAXIMO_GRUPOS_DO_RELATORIO).map((item, i) => {
    const v = objeto(item, `volume[${i}]`);
    return { grupo: texto(v.grupo, `volume[${i}].grupo`, MAXIMO_NOME), series: inteiro(v.series, `volume[${i}].series`) };
  });

  const cargas = lista(r.cargas, 'cargas', MAXIMO_CARGAS_DO_RELATORIO).map((item, i) => {
    const c = objeto(item, `cargas[${i}]`);
    return {
      nome: texto(c.nome, `cargas[${i}].nome`, MAXIMO_NOME), primeiraKg: numero(c.primeiraKg, `cargas[${i}].primeiraKg`, MAXIMO_CARGA_KG),
      melhorKg: numero(c.melhorKg, `cargas[${i}].melhorKg`, MAXIMO_CARGA_KG), sessoes: inteiro(c.sessoes, `cargas[${i}].sessoes`, 1),
    };
  });

  const medidas = lista(r.medidas, 'medidas', MAXIMO_MEDIDAS_DO_RELATORIO).map((item, i) => {
    const m = objeto(item, `medidas[${i}]`);
    if (typeof m.chave !== 'string' || !chaveDeMedida.test(m.chave)) recusar(`medidas[${i}].chave`);
    return { chave: m.chave, inicial: nulo(m.inicial, (v) => ponto(v, `medidas[${i}].inicial`)), final: nulo(m.final, (v) => ponto(v, `medidas[${i}].final`)) };
  });
  if (new Set(medidas.map((m) => m.chave)).size !== medidas.length) recusar('medidas');

  return {
    estado: r.estado as EstadoRelatorioCiclo, inicio, fim, ate,
    semanasDecorridas: inteiro(r.semanasDecorridas, 'semanasDecorridas', 0, MAXIMO_SEMANAS_DO_RELATORIO),
    totalSemanas: nulo(r.totalSemanas, (v) => inteiro(v, 'totalSemanas', 1, MAXIMO_SEMANAS_DO_RELATORIO)),
    aderencia: aderencia(objeto(r.aderencia, 'aderencia'), 'aderencia'),
    semanas, blocos, totalSeries: inteiro(r.totalSeries, 'totalSeries'), volume, cargas, medidas,
  };
}
