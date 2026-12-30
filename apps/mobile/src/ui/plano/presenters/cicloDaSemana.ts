import type { Plano, PosicaoNoPlano } from '../../../domain/plano/entities/Plano';
import type { CicloDaSemana } from '../../shared/cicloDaSemana';
import type { AppLocale } from '../../shared/i18n';

import { resumoDoCiclo } from './rascunhoPlano';
import { textoDoCiclo } from './textoDoCiclo';

type Traduz = (chave: string, params?: Record<string, string | number>) => string;

/** O ciclo de hoje para a aba Sessão; `null` para quem treina sem periodizar. */
export function cicloDaSemana(plano: Plano | null, posicao: PosicaoNoPlano | null, t: Traduz, locale: AppLocale): CicloDaSemana | null {
  const resumo = resumoDoCiclo(plano, posicao);
  const linha = textoDoCiclo(resumo, t, locale);
  if (resumo.tipo === 'continuo' || !posicao || !linha) return null;

  const { bloco } = posicao;
  const detalhe = bloco.regra === 'livre'
    ? t(`plano.editor.objetivo.${bloco.objetivo}`)
    : `${t(`plano.editor.objetivo.${bloco.objetivo}`)} · ${t(`plano.editor.regra.${bloco.regra}`)}`;
  if (resumo.tipo !== 'em-andamento') {
    return { titulo: linha, bloco: bloco.nome, detalhe, linha, progresso: null, rodape: null };
  }

  const titulo = resumo.semanasDoBloco == null
    ? t('plano.sessao.semanaSemFim', { semana: resumo.semanaNoBloco })
    : t('plano.sessao.semana', { semana: resumo.semanaNoBloco, total: resumo.semanasDoBloco });
  const total = resumo.totalSemanas;
  return {
    titulo, bloco: bloco.nome, detalhe, linha,
    progresso: total ? Math.min(1, resumo.semanaNoPlano / total) : null,
    rodape: total ? t('plano.sessao.semanaDoCiclo', { semana: resumo.semanaNoPlano, total }) : null,
  };
}
