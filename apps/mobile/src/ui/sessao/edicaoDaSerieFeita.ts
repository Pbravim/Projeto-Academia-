/** Regras da edição de uma série já feita, sem React nem E/S. */
import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';

import {
  type ErroDaSerie, type TipoDeRegistro, validarSerie, type ValoresDaSerie, type ValoresDigitados,
} from './formularioDaSerie';

const texto = (numero: number | null): string => (numero != null ? String(numero) : '');

/** O formulário com o que foi feito na série (nunca com o prescrito). */
export function valoresDaSerieFeita(tipo: TipoDeRegistro, serie: SerieComSegmentos): ValoresDigitados {
  const duracao = serie.duracaoSegundos;
  const emMinutos = tipo === 'cardio' && duracao != null;
  return {
    carga: serie.cargaKg ?? '',
    repeticoes: serie.repeticoes ?? '',
    minutos: emMinutos ? String(Math.floor(duracao / 60)) : '',
    segundos: emMinutos ? String(duracao % 60) : texto(duracao),
    intensidade: texto(serie.intensidade),
    distancia: texto(serie.distanciaMetros),
  };
}

/** "42,5", "42.5" e 42.5 são o mesmo valor; vazio continua vazio. */
const normalizado = (valor: string | number): string =>
  (String(valor).trim() === '' ? '' : String(parseDecimalInput(String(valor))));

/** O que conta em cada tipo: campo que o tipo não mostra não vira mudança. */
function medidas(tipo: TipoDeRegistro, cargaOpcional: boolean, valores: ValoresDigitados): string[] {
  const { carga, repeticoes, minutos, segundos, intensidade, distancia } = valores;
  if (tipo === 'cardio') {
    const total = (Number(minutos) || 0) * 60 + (Number(segundos) || 0);
    return [String(total), normalizado(intensidade), normalizado(distancia)];
  }
  // Com carga opcional, zero e vazio são "sem carga".
  const opcional = cargaOpcional ? [normalizado(carga).replace(/^0$/, '')] : [];
  if (tipo === 'hold') return [normalizado(segundos), ...opcional];
  if (tipo === 'reps_only') return [normalizado(repeticoes), ...opcional];
  return [normalizado(carga), normalizado(repeticoes)];
}

export function edicaoMudou(
  tipo: TipoDeRegistro, cargaOpcional: boolean, serie: SerieComSegmentos, valores: ValoresDigitados,
): boolean {
  const antes = medidas(tipo, cargaOpcional, valoresDaSerieFeita(tipo, serie));
  return medidas(tipo, cargaOpcional, valores).some((medida, i) => medida !== antes[i]);
}

export interface EntradaDaEdicao extends ValoresDaSerie {
  serieId: string;
  /** Vai sempre: sem ela a gravação apagaria a observação. */
  observacao: string | null;
}

export type ResultadoDaEdicao = { ok: true; entrada: EntradaDaEdicao } | { ok: false; erro: ErroDaSerie };

/** O que gravar ao salvar a edição, ou o campo que não vale. */
export function entradaDaEdicao(
  tipo: TipoDeRegistro, cargaOpcional: boolean, serie: SerieComSegmentos, valores: ValoresDigitados,
): ResultadoDaEdicao {
  const validacao = validarSerie(tipo, cargaOpcional, valores);
  if (!validacao.ok) return validacao;
  return { ok: true, entrada: { serieId: serie.id, ...validacao.valores, observacao: serie.observacao } };
}
