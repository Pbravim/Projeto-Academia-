import type { AppLocale } from '../../shared/i18n';
import { formatShortDate } from '../../shared/i18n/formatters';

import type { ResumoDoCiclo } from './rascunhoPlano';

type Traduz = (chave: string, params?: Record<string, string | number>) => string;

/** `AAAA-MM-DD` como data local (sem escorregar um dia por causa do fuso). */
export function dataLocal(iso: string): Date {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return new Date(ano, mes - 1, dia, 12);
}

/** A linha sobre o ciclo no cartão do Plano da Semana; `null` para quem treina sem periodizar. */
export function textoDoCiclo(resumo: ResumoDoCiclo, t: Traduz, locale: AppLocale): string | null {
  if (resumo.tipo === 'continuo') return null;
  if (resumo.tipo === 'nao-iniciado') {
    return t('plano.ciclo.naoIniciado', { bloco: resumo.bloco, data: formatShortDate(dataLocal(resumo.dataInicio), locale) });
  }
  if (resumo.tipo === 'encerrado') return t('plano.ciclo.encerrado', { bloco: resumo.bloco });
  return resumo.semanasDoBloco == null
    ? t('plano.ciclo.semanaSemFim', { semana: resumo.semanaNoBloco, bloco: resumo.bloco })
    : t('plano.ciclo.semana', { semana: resumo.semanaNoBloco, total: resumo.semanasDoBloco, bloco: resumo.bloco });
}
