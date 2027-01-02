/** Regras do registro de série, sem React nem E/S: o que vale, o que falta e o que o "Concluir exercício" grava. */
import type { TrackingType } from '../../domain/exercises/entities/Exercise';
import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';
import { cargasOpcionaisQueFaltam } from '../../domain/progressao/sessoesAnteriores';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';
import type { AppLocale } from '../shared/i18n/core';

import { textoDaSerieComCargaOpcional } from './presenters/buildUltimaSessaoViewModel';
import { lerCargaOpcional } from './valoresDoFormulario';

export type TipoDeRegistro = TrackingType;
export type CampoDaSerie = 'carga' | 'repeticoes' | 'duracao' | 'intensidade' | 'distancia';

/** O que está no formulário. Carga e repetições vindas do seletor chegam como número. */
export interface ValoresDigitados {
  carga: string | number;
  repeticoes: string | number;
  minutos: string;
  /** No registro por tempo (`hold`), a duração inteira. */
  segundos: string;
  intensidade: string;
  distancia: string;
}

export interface ValoresDaSerie {
  cargaKg?: number;
  repeticoes?: number;
  duracaoSegundos?: number;
  intensidade?: number;
  distanciaMetros?: number;
}

type ChaveDeErro =
  | 'sessao.detalhe.cargaInvalida'
  | 'sessao.detalhe.repsInvalidas'
  | 'sessao.detalhe.duracaoInvalidaCardio'
  | 'sessao.detalhe.duracaoInvalidaHold'
  | 'sessao.detalhe.intensidadeInvalida'
  | 'sessao.detalhe.distanciaInvalida';

export interface ErroDaSerie { campo: CampoDaSerie; chave: ChaveDeErro }

export type ResultadoDaValidacao = { ok: true; valores: ValoresDaSerie } | { ok: false; erro: ErroDaSerie };

const recusar = (campo: CampoDaSerie, chave: ChaveDeErro): ResultadoDaValidacao => ({ ok: false, erro: { campo, chave } });
const aceitar = (valores: ValoresDaSerie): ResultadoDaValidacao => ({ ok: true, valores });

const decimal = (valor: string | number): number => (typeof valor === 'number' ? valor : parseDecimalInput(valor));
const inteiro = (valor: string | number): number => parseInt(String(valor), 10);
const naoNegativo = (numero: number): boolean => Number.isFinite(numero) && numero >= 0;
const positivo = (numero: number): boolean => Number.isInteger(numero) && numero >= 1;
const duracaoCardio = ({ minutos, segundos }: ValoresDigitados): number => (inteiro(minutos) || 0) * 60 + (inteiro(segundos) || 0);

/** Campo decimal que pode ficar vazio: `undefined` sem valor, `NaN` quando o texto não vale. */
function lerOpcional(texto: string): number | undefined {
  if (texto.trim() === '') return undefined;
  const numero = parseDecimalInput(texto);
  return naoNegativo(numero) ? numero : NaN;
}

function validarCardio(valores: ValoresDigitados): ResultadoDaValidacao {
  const duracaoSegundos = duracaoCardio(valores);
  if (!positivo(duracaoSegundos)) return recusar('duracao', 'sessao.detalhe.duracaoInvalidaCardio');
  const intensidade = lerOpcional(valores.intensidade);
  if (Number.isNaN(intensidade)) return recusar('intensidade', 'sessao.detalhe.intensidadeInvalida');
  const distanciaMetros = lerOpcional(valores.distancia);
  if (Number.isNaN(distanciaMetros)) return recusar('distancia', 'sessao.detalhe.distanciaInvalida');
  return aceitar({ duracaoSegundos, intensidade, distanciaMetros });
}

/** Acrescenta a carga opcional à medida já validada. */
function comCargaOpcional(medida: ValoresDaSerie, cargaOpcional: boolean, carga: string | number): ResultadoDaValidacao {
  const cargaKg = cargaOpcional ? lerCargaOpcional(String(carga)) : undefined;
  if (Number.isNaN(cargaKg)) return recusar('carga', 'sessao.detalhe.cargaInvalida');
  return aceitar({ ...medida, cargaKg });
}

function validarHold(cargaOpcional: boolean, { segundos, carga }: ValoresDigitados): ResultadoDaValidacao {
  const duracaoSegundos = inteiro(segundos);
  if (!positivo(duracaoSegundos)) return recusar('duracao', 'sessao.detalhe.duracaoInvalidaHold');
  return comCargaOpcional({ duracaoSegundos }, cargaOpcional, carga);
}

function validarRepsOnly(cargaOpcional: boolean, { repeticoes, carga }: ValoresDigitados): ResultadoDaValidacao {
  const reps = inteiro(repeticoes);
  if (!positivo(reps)) return recusar('repeticoes', 'sessao.detalhe.repsInvalidas');
  return comCargaOpcional({ repeticoes: reps }, cargaOpcional, carga);
}

function validarForca({ carga, repeticoes }: ValoresDigitados): ResultadoDaValidacao {
  const cargaKg = decimal(carga);
  if (!naoNegativo(cargaKg)) return recusar('carga', 'sessao.detalhe.cargaInvalida');
  const reps = inteiro(repeticoes);
  if (!positivo(reps)) return recusar('repeticoes', 'sessao.detalhe.repsInvalidas');
  return aceitar({ cargaKg, repeticoes: reps });
}

/** Os valores prontos para gravar ou o primeiro campo que não vale. Tipo desconhecido vale como carga × repetições. */
export function validarSerie(tipo: TipoDeRegistro, cargaOpcional: boolean, valores: ValoresDigitados): ResultadoDaValidacao {
  if (tipo === 'cardio') return validarCardio(valores);
  if (tipo === 'hold') return validarHold(cargaOpcional, valores);
  if (tipo === 'reps_only') return validarRepsOnly(cargaOpcional, valores);
  return validarForca(valores);
}

export function seriesQueFaltam(meta: number | null | undefined, registradas: number): number {
  return Math.max(0, (meta ?? 0) - registradas);
}

export interface ContextoDoConcluir {
  tipo: TipoDeRegistro;
  cargaOpcional: boolean;
  exercicio: Pick<SessaoExercicioPrimitives,
    'seriesRecomendadas' | 'execucoesRecomendadas' | 'cargaPadrao' | 'duracaoRecomendadaSegundos'
    | 'intensidadeRecomendada' | 'distanciaRecomendadaMetros'>;
  valores: ValoresDigitados;
  /** Quantas séries o exercício já tem. */
  registradas: number;
  /** Cargas das séries válidas de hoje (`null` = sem carga). */
  cargasDeHoje: readonly (number | null)[];
  historico: ExecucaoExercicio[];
}

function cardioDoConcluir({ exercicio, valores }: ContextoDoConcluir): ValoresDaSerie {
  const total = duracaoCardio(valores);
  const intensidade = parseDecimalInput(valores.intensidade);
  const distancia = parseDecimalInput(valores.distancia);
  return {
    duracaoSegundos: positivo(total) ? total : (exercicio.duracaoRecomendadaSegundos ?? 60),
    intensidade: naoNegativo(intensidade) ? intensidade : (exercicio.intensidadeRecomendada ?? undefined),
    distanciaMetros: naoNegativo(distancia) ? distancia : (exercicio.distanciaRecomendadaMetros ?? undefined),
  };
}

/** A série que o "Concluir" repete: o formulário ou, onde ele não vale, o prescrito. */
function serieDoConcluir(contexto: ContextoDoConcluir): ValoresDaSerie {
  const { tipo, exercicio, valores } = contexto;
  if (tipo === 'cardio') return cardioDoConcluir(contexto);
  if (tipo === 'hold') {
    const segundos = inteiro(valores.segundos);
    return { duracaoSegundos: positivo(segundos) ? segundos : (exercicio.duracaoRecomendadaSegundos ?? 30) };
  }
  const reps = inteiro(valores.repeticoes);
  if (tipo === 'reps_only') return { repeticoes: positivo(reps) ? reps : (exercicio.execucoesRecomendadas ?? 1) };
  const carga = decimal(valores.carga);
  return {
    cargaKg: naoNegativo(carga) ? carga : (exercicio.cargaPadrao ?? 0),
    repeticoes: positivo(reps) ? reps : (exercicio.execucoesRecomendadas ?? 1),
  };
}

/** Carga opcional: as séries que faltam, uma a uma, cada qual com a sua carga. */
function seriesComCargaOpcional(contexto: ContextoDoConcluir, quantas: number): ValoresDaSerie[] {
  const { tipo, exercicio, valores, cargasDeHoje, historico } = contexto;
  const digitado = inteiro(tipo === 'hold' ? valores.segundos : valores.repeticoes);
  const medida = tipo === 'hold'
    ? { repeticoes: undefined, duracaoSegundos: positivo(digitado) ? digitado : (exercicio.duracaoRecomendadaSegundos ?? 30) }
    : { repeticoes: positivo(digitado) ? digitado : (exercicio.execucoesRecomendadas ?? 1), duracaoSegundos: undefined };
  const doCampo = lerCargaOpcional(String(valores.carga)) ?? null;
  return cargasOpcionaisQueFaltam(quantas, doCampo, cargasDeHoje, historico)
    .map((cargaKg) => ({ ...medida, cargaKg: cargaKg ?? undefined }));
}

/** As séries que o "Concluir exercício" registra sozinho. */
export function seriesQueSeraoGravadas(contexto: ContextoDoConcluir): ValoresDaSerie[] {
  const quantas = seriesQueFaltam(contexto.exercicio.seriesRecomendadas, contexto.registradas);
  if (quantas === 0) return [];
  if (contexto.cargaOpcional) return seriesComCargaOpcional(contexto, quantas);
  const serie = serieDoConcluir(contexto);
  return Array.from({ length: quantas }, () => ({ ...serie }));
}

/** O que o diálogo diz que vai gravar; `null` quando ele não descreve as séries. */
export function textoDoQueSeraGravado(
  tipo: TipoDeRegistro, cargaOpcional: boolean, series: readonly ValoresDaSerie[],
  locale: AppLocale, formatarNumero: (numero: number, locale: AppLocale) => string,
): { count: number; serie: string } | null {
  const count = series.length;
  if (count === 0) return null;
  if (cargaOpcional) {
    const textos = series.map(({ cargaKg, repeticoes, duracaoSegundos }) => textoDaSerieComCargaOpcional(
      { cargaKg: cargaKg ?? null, repeticoes: repeticoes ?? null, duracaoSegundos: duracaoSegundos ?? null },
      locale, formatarNumero,
    ));
    return { count, serie: new Set(textos).size === 1 ? textos[0] : textos.join(' | ') };
  }
  if (tipo !== 'reps_load') return null;
  const [{ cargaKg, repeticoes }] = series;
  return { count, serie: `${formatarNumero(cargaKg!, locale)} kg × ${repeticoes}` };
}
