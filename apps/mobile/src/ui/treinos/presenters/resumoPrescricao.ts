import type { AppLocale } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';

import { formatFaixa, interpretarFaixa } from './faixaReps';

export interface PrescricaoTexto {
  series: string;
  repeticoes: string;
  carga: string;
  descanso: string;
  /** Teto da faixa de repetições (opcional). */
  repeticoesMax?: string;
  /** Esforço alvo, repetições na reserva (opcional). */
  rir?: string;
}

/** Descansos mais usados, em segundos, oferecidos como atalho no editor do treino. */
export const ATALHOS_DESCANSO = [30, 45, 60, 90, 120, 180] as const;

/** 180 → "3 min"; 90 → "1 min 30 s"; 45 → "45 s". */
export function formatDescanso(segundos: number): string {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  if (min === 0) return `${seg} s`;
  return seg === 0 ? `${min} min` : `${min} min ${seg} s`;
}

const inteiro = (texto: string): number | null => {
  const n = Number.parseInt(texto, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * A prescrição do exercício numa linha, para o cartão recolhido do editor:
 * "3 × 10 · 20 kg · 3 min". Campos vazios ficam de fora; sem nada, `null`.
 */
export function resumoPrescricao(valores: PrescricaoTexto, locale: AppLocale, noGrupo = false): string | null {
  const series = noGrupo ? null : inteiro(valores.series);
  const piso = inteiro(valores.repeticoes);
  const { execucoesMaximas, rirAlvo } = interpretarFaixa(valores.repeticoes, { max: valores.repeticoesMax ?? '', rir: valores.rir ?? '' });
  const reps = piso ? formatFaixa(piso, execucoesMaximas) : null;
  const carga = Number.parseFloat(valores.carga.replace(',', '.'));
  const descanso = noGrupo ? null : inteiro(valores.descanso);

  const partes: string[] = [];
  if (series && reps) partes.push(`${series} × ${reps}`);
  else if (series) partes.push(`${series} ×`);
  else if (reps) partes.push(`× ${reps}`);
  if (Number.isFinite(carga) && carga > 0) partes.push(`${formatNumber(carga, locale)} kg`);
  if (rirAlvo !== null) partes.push(`RIR ${rirAlvo}`);
  if (descanso) partes.push(formatDescanso(descanso));
  return partes.length > 0 ? partes.join(' · ') : null;
}
