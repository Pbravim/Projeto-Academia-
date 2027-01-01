import type { AppLocale } from '../../shared/i18n';
import { translate } from '../../shared/i18n/core';
import { formatShortDate } from '../../shared/i18n/formatters';

export interface TreinoResumo {
  exercicios: number;
  /** Início da última sessão finalizada deste treino, se houver. */
  ultimaSessao: string | null;
}

/** "6 exercícios · último treino 28/12" para o cartão do treino. */
export function treinoCardMeta(resumo: TreinoResumo | undefined, locale: AppLocale): string | null {
  if (!resumo) return null;
  const exercicios = resumo.exercicios === 0
    ? translate(locale, 'treinos.list.meta.semExercicios')
    : translate(locale, resumo.exercicios === 1 ? 'treinos.list.meta.exercicio' : 'treinos.list.meta.exercicios', { count: resumo.exercicios });
  const ultimo = resumo.ultimaSessao
    ? translate(locale, 'treinos.list.meta.ultimo', { data: formatShortDate(resumo.ultimaSessao, locale) })
    : translate(locale, 'treinos.list.meta.nuncaFeito');
  return `${exercicios} · ${ultimo}`;
}
