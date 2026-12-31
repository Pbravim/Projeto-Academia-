import type { TrechoDoHistorico } from '@academia/contracts';

/** Tetos do histórico: bem acima de qualquer uso real, e suficientes para limitar o que se guarda. */
export const MAXIMO_TRECHOS = 60;
export const MAXIMO_BLOCOS_POR_TRECHO = 100;
const MAXIMO_NOME = 255;
/** O mesmo teto de duração de um bloco sincronizado. */
const MAXIMO_SEMANAS = 52;

const OBJETIVOS = new Set(['hipertrofia', 'forca', 'resistencia', 'deload', 'livre']);
const DIAS = new Set(['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']);
const DIA_MS = 86_400_000;

/** Número do dia de uma data `AAAA-MM-DD` que existe no calendário; `null` para o resto. */
function dia(valor: unknown): number | null {
  if (typeof valor !== 'string' || !/^(19|2\d)\d\d-\d\d-\d\d$/.test(valor)) return null;
  const instante = Date.parse(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(instante) && new Date(instante).toISOString().startsWith(valor) ? instante / DIA_MS : null;
}

/** Objeto simples com exatamente estas chaves. */
function temAsChaves(valor: unknown, chaves: readonly string[]): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
    && Object.keys(valor).length === chaves.length && chaves.every((chave) => Object.prototype.hasOwnProperty.call(valor, chave));
}

function blocoValido(bloco: unknown): boolean {
  if (!temAsChaves(bloco, ['nome', 'objetivo', 'semanas', 'dias'])) return false;
  const { nome, objetivo, semanas, dias } = bloco;
  return typeof nome === 'string' && nome.length <= MAXIMO_NOME && !nome.includes('\u0000')
    && typeof objetivo === 'string' && OBJETIVOS.has(objetivo)
    && (semanas === null || (Number.isInteger(semanas) && (semanas as number) >= 1 && (semanas as number) <= MAXIMO_SEMANAS))
    && Array.isArray(dias) && dias.length <= DIAS.size && new Set(dias).size === dias.length && dias.every((d) => DIAS.has(d));
}

function trechoValido(trecho: unknown): boolean {
  if (!temAsChaves(trecho, ['de', 'ate', 'inicio', 'blocos'])) return false;
  const de = dia(trecho.de);
  const ate = dia(trecho.ate);
  const { blocos } = trecho;
  return de !== null && ate !== null && ate >= de - 1 && dia(trecho.inicio) !== null
    && Array.isArray(blocos) && blocos.length <= MAXIMO_BLOCOS_POR_TRECHO && blocos.every(blocoValido);
}

export function historicoDoInicioValido(valor: unknown): valor is TrechoDoHistorico[] {
  return Array.isArray(valor) && valor.length <= MAXIMO_TRECHOS && valor.every(trechoValido);
}
