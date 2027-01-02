/**
 * Estado do formulário de série: um objeto serializável e funções puras, sem React nem E/S.
 * A tela simples guarda um (`useFormularioDaSerie`); a de grupo pode guardar um por exercício.
 * Função que não muda nada devolve o mesmo objeto.
 */
import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';
import { proximaCargaOpcional } from '../../domain/progressao/sessoesAnteriores';
import { incrementoDeCarga } from '../../domain/progressao/sugestaoDoBloco';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';
import type { AppLocale } from '../shared/i18n/core';

import { cargaEstaNoSeletor, KG_VALUES, kgToIndex } from './cargaValues';
import type { TipoDeRegistro, ValoresDigitados } from './formularioDaSerie';
import { aceitaCargaOpcional, cargaParaCampo, semZeroAEsquerda, valoresIniciais } from './valoresDoFormulario';

/** Quantas repetições o seletor tem: 1 a 30. */
export const REPS_NO_SELETOR = 30;

export type ModoDoCampo = 'carousel' | 'text';
export type CampoComSeletor = 'carga' | 'reps';

/** O que o modo "passos" (− e +) precisa saber para escrever no campo. */
export interface OpcoesDosPassos {
  locale: AppLocale;
  /** Carga opcional: vazio é "sem carga". */
  cargaOpcional: boolean;
}

export interface EstadoDoFormulario {
  cargaModo: ModoDoCampo;
  cargaIndice: number;
  cargaTexto: string;
  cargaErro: string | null;
  /** A pessoa mexeu (ou o valor é o de hoje): o histórico não troca mais. */
  cargaMexida: boolean;
  /**
   * Carga opcional digitada e ainda não gravada; `enviadaCom` é quantas séries havia ao mandar gravar.
   * Só a série gravada a consome: apagar, desfazer ou editar outra série não mexe no que foi digitado.
   */
  cargaDigitada: { enviadaCom: number | null } | null;
  repsModo: ModoDoCampo;
  repsIndice: number;
  repsTexto: string;
  repsMexidas: boolean;
  duracaoMin: string;
  duracaoSeg: string;
  intensidade: string;
  distancia: string;
  /** Duração inteira do registro por tempo (`hold`). */
  holdSeg: string;
  /** Repetições do registro sem carga (`reps_only`). */
  repsSoTexto: string;
  /** O teclado só sobe quando a pessoa pede para digitar, não ao abrir a tela. */
  pediuDigitar: boolean;
  /** Presente no modo "passos", em que o texto é o que vale; ausente no modo seletor (`passosDoFormulario`). */
  passos?: OpcoesDosPassos;
}

const indiceDasReps = (reps: number): number => Math.max(0, Math.min(reps - 1, REPS_NO_SELETOR - 1));
const texto = (numero: number | null): string => (numero != null ? String(numero) : '');

/** Carga que o app propõe para a próxima série de um exercício de carga opcional. */
export function cargaPropostaDe(
  exercicio: SessaoExercicioPrimitives, series: readonly SerieComSegmentos[], historico: ExecucaoExercicio[],
): number | null {
  if (!aceitaCargaOpcional(exercicio)) return null;
  const deHoje = series.filter((s) => s.tipoSerie === 'valida').map((s) => s.cargaKg || null);
  return proximaCargaOpcional(deHoje, historico, exercicio.cargaPadrao);
}

/**
 * O formulário ao abrir o exercício. O histórico só entra aqui na carga opcional; carga e repetições
 * de referência chegam por `aoChegarCargaDoHistorico` e `aoChegarRepsDoHistorico`.
 */
export function iniciar(
  exercicio: SessaoExercicioPrimitives, series: readonly SerieComSegmentos[], historico: ExecucaoExercicio[], locale: AppLocale,
): EstadoDoFormulario {
  const inicio = valoresIniciais(exercicio, series);
  const reps = inicio.repeticoes ?? 8;
  const duracao = inicio.duracaoSegundos;
  return {
    // Carga que o seletor não tem (feita ou prescrita) abre digitada, com o valor exato.
    cargaModo: inicio.cargaKg != null && !cargaEstaNoSeletor(inicio.cargaKg) ? 'text' : 'carousel',
    cargaIndice: inicio.cargaKg != null ? kgToIndex(inicio.cargaKg) : 0,
    cargaTexto: aceitaCargaOpcional(exercicio)
      ? cargaParaCampo(cargaPropostaDe(exercicio, series, historico), locale) : texto(inicio.cargaKg),
    cargaErro: null,
    cargaMexida: inicio.daUltimaSerie,
    cargaDigitada: null,
    repsModo: inicio.daUltimaSerie && reps > REPS_NO_SELETOR ? 'text' : 'carousel',
    repsIndice: indiceDasReps(reps),
    repsTexto: String(reps),
    repsMexidas: inicio.daUltimaSerie,
    duracaoMin: duracao != null ? String(Math.floor(duracao / 60)) : '',
    duracaoSeg: duracao != null ? String(duracao % 60) : '',
    intensidade: texto(inicio.intensidade),
    distancia: texto(inicio.distanciaMetros),
    holdSeg: texto(duracao),
    repsSoTexto: texto(inicio.repeticoes),
    pediuDigitar: false,
  };
}

const CHAVE_DO_CAMPO = {
  carga: 'cargaTexto',
  reps: 'repsTexto',
  repsSo: 'repsSoTexto',
  duracaoMin: 'duracaoMin',
  duracaoSeg: 'duracaoSeg',
  hold: 'holdSeg',
  intensidade: 'intensidade',
  distancia: 'distancia',
} as const;

export type CampoDigitavel = keyof typeof CHAVE_DO_CAMPO;

/** A pessoa digitou num campo. */
export function mudar(estado: EstadoDoFormulario, campo: CampoDigitavel, digitado: string): EstadoDoFormulario {
  const chave = CHAVE_DO_CAMPO[campo];
  const novo = { ...estado, [chave]: semZeroAEsquerda(digitado, estado[chave]) };
  if (campo === 'reps') return { ...novo, repsMexidas: true };
  if (campo !== 'carga') return novo;
  return { ...novo, cargaMexida: true, cargaDigitada: { enviadaCom: null }, cargaErro: null };
}

export const rolarCarga = (estado: EstadoDoFormulario, indice: number): EstadoDoFormulario =>
  ({ ...estado, cargaIndice: indice, cargaMexida: true });

export const rolarReps = (estado: EstadoDoFormulario, indice: number): EstadoDoFormulario =>
  ({ ...estado, repsIndice: indice, repsMexidas: true });

/** Os botões "±kg" do campo digitado. */
export function passo(estado: EstadoDoFormulario, delta: number): EstadoDoFormulario {
  const atual = parseDecimalInput(estado.cargaTexto);
  const base = Number.isFinite(atual) && atual >= 0 ? atual : 0;
  return { ...estado, cargaTexto: String(Math.max(0, Math.round((base + delta) * 10) / 10)), cargaMexida: true };
}

/** O − e o + da carga. Campo vazio ou inválido parte de zero; nunca fica negativa. */
export function passoDaCarga(valorAtual: number, direcao: 1 | -1): number {
  const base = Number.isFinite(valorAtual) && valorAtual >= 0 ? valorAtual : 0;
  return Math.max(0, Math.round((base + direcao * incrementoDeCarga(base, direcao)) * 100) / 100);
}

/** O − e o + das repetições: de 1 em 1, nunca menos que 1. */
export const passoDasReps = (valorAtual: number, direcao: 1 | -1): number =>
  Math.max(1, (Number.isFinite(valorAtual) ? valorAtual : 0) + direcao);

/** "Digitar": o campo recebe o que o seletor mostrava. */
export function usarTexto(estado: EstadoDoFormulario, campo: CampoComSeletor): EstadoDoFormulario {
  if (campo === 'carga') {
    return { ...estado, pediuDigitar: true, cargaTexto: String(KG_VALUES[estado.cargaIndice]), cargaModo: 'text' };
  }
  return { ...estado, pediuDigitar: true, repsTexto: String(estado.repsIndice + 1), repsModo: 'text' };
}

function cargaNoSeletor(estado: EstadoDoFormulario): EstadoDoFormulario {
  const carga = parseDecimalInput(estado.cargaTexto);
  const vale = Number.isFinite(carga) && carga >= 0;
  return { ...estado, cargaIndice: vale ? kgToIndex(carga) : estado.cargaIndice, cargaModo: 'carousel' };
}

function repsNoSeletor(estado: EstadoDoFormulario): EstadoDoFormulario {
  const reps = parseInt(estado.repsTexto, 10);
  const vale = Number.isInteger(reps) && reps >= 1 && reps <= REPS_NO_SELETOR;
  return { ...estado, repsIndice: vale ? reps - 1 : estado.repsIndice, repsModo: 'carousel' };
}

/** "Rolar": o seletor vai para o que foi digitado, se couber nele. */
export const usarSeletor = (estado: EstadoDoFormulario, campo: CampoComSeletor): EstadoDoFormulario =>
  (campo === 'carga' ? cargaNoSeletor(estado) : repsNoSeletor(estado));

export type SugestaoUsada =
  | { origem: 'progressao'; cargaKg: number }
  | { origem: 'bloco'; cargaKg: number; repeticoes: number };

/** A carga do bloco vem do seletor: não troca de modo nem abre o teclado, salvo se passar dele. */
function usarBloco(estado: EstadoDoFormulario, cargaKg: number, reps: number): EstadoDoFormulario {
  const cabeCarga = cargaEstaNoSeletor(cargaKg);
  const cabemReps = reps <= REPS_NO_SELETOR;
  return {
    ...estado,
    cargaMexida: true,
    repsMexidas: true,
    cargaTexto: String(cargaKg),
    cargaIndice: cabeCarga ? kgToIndex(cargaKg) : estado.cargaIndice,
    cargaModo: cabeCarga ? estado.cargaModo : 'text',
    repsTexto: String(reps),
    repsIndice: cabemReps ? reps - 1 : estado.repsIndice,
    repsModo: cabemReps ? estado.repsModo : 'text',
  };
}

/** O botão "Usar" de uma sugestão. */
export function usar(estado: EstadoDoFormulario, sugestao: SugestaoUsada): EstadoDoFormulario {
  if (sugestao.origem === 'bloco') return usarBloco(estado, sugestao.cargaKg, sugestao.repeticoes);
  // A de +2,5 kg abre digitada: o valor exato pode não existir no seletor.
  return { ...estado, cargaMexida: true, pediuDigitar: true, cargaTexto: String(sugestao.cargaKg), cargaModo: 'text' };
}

/** Sem carga prescrita, o seletor abre na carga da última sessão, até a pessoa mexer nela. */
export function aoChegarCargaDoHistorico(estado: EstadoDoFormulario, cargaKg: number | null): EstadoDoFormulario {
  if (cargaKg == null || estado.cargaMexida) return estado;
  if (estado.passos) return { ...estado, cargaTexto: cargaParaCampo(cargaKg, estado.passos.locale) };
  return { ...estado, cargaIndice: kgToIndex(cargaKg), cargaTexto: String(cargaKg) };
}

/** As repetições abrem no que foi feito na última sessão, até a pessoa mexer nelas. */
export function aoChegarRepsDoHistorico(estado: EstadoDoFormulario, reps: number | null): EstadoDoFormulario {
  if (reps == null || estado.repsMexidas || reps < 1) return estado;
  // O teto é do seletor: o campo digitado aceita mais.
  if (estado.passos) return { ...estado, repsTexto: String(reps) };
  if (reps > REPS_NO_SELETOR) return estado;
  return { ...estado, repsIndice: reps - 1, repsTexto: String(reps) };
}

/** Carga opcional: a cada série o campo recebe a proposta, menos quando a pessoa já digitou a desta série. */
export function aoMudarSeries(
  estado: EstadoDoFormulario, proposta: number | null, registradas: number, locale: AppLocale,
): EstadoDoFormulario {
  const digitada = estado.cargaDigitada;
  if (digitada && (digitada.enviadaCom === null || registradas <= digitada.enviadaCom)) return estado;
  return { ...estado, cargaDigitada: null, cargaErro: null, cargaTexto: cargaParaCampo(proposta, locale) };
}

/** Mandou gravar com `registradas` séries: a próxima série consome a carga digitada. */
export function marcarCargaEnviada(estado: EstadoDoFormulario, registradas: number): EstadoDoFormulario {
  return estado.cargaDigitada ? { ...estado, cargaDigitada: { enviadaCom: registradas } } : estado;
}

/** Não gravou: a carga digitada volta a esperar a série. */
export function envioFalhou(estado: EstadoDoFormulario): EstadoDoFormulario {
  return estado.cargaDigitada ? { ...estado, cargaDigitada: { enviadaCom: null } } : estado;
}

export const comErroDeCarga = (estado: EstadoDoFormulario, cargaErro: string): EstadoDoFormulario =>
  ({ ...estado, cargaErro });

/** O formulário como `validarSerie` e o "Concluir exercício" o leem. */
export function valoresDigitados(estado: EstadoDoFormulario, tipo: TipoDeRegistro, cargaOpcional: boolean): ValoresDigitados {
  return {
    // Fora de carga × repetições, a carga (opcional) só existe como texto, qualquer que seja o modo.
    carga: cargaOpcional || estado.cargaModo === 'text' ? estado.cargaTexto : KG_VALUES[estado.cargaIndice],
    repeticoes: tipo === 'reps_only' ? estado.repsSoTexto
      : estado.repsModo === 'carousel' ? estado.repsIndice + 1 : estado.repsTexto,
    minutos: estado.duracaoMin,
    segundos: tipo === 'hold' ? estado.holdSeg : estado.duracaoSeg,
    intensidade: estado.intensidade,
    distancia: estado.distancia,
  };
}
