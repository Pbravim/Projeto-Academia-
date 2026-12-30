import { type ReactNode, useEffect, useMemo, useRef } from 'react';

import { CicloDaSemanaContext } from '../shared/cicloDaSemana';
import { useT } from '../shared/i18n';
import { useLocale } from '../shared/i18n/localeContext';
import { useTabActive } from '../shared/tabActivity';

import { type PlanoCicloDependencies, usePlanoCicloController } from './hooks/usePlanoCicloController';
import { cicloDaSemana } from './presenters/cicloDaSemana';

const semAviso = () => undefined;

/**
 * Fornece o ciclo de hoje às telas da aba em que está montado. Ao voltar para
 * a aba, confere de novo o bloco do dia (o plano pode ter sido editado noutra
 * aba, ou o calendário pode ter virado).
 */
export function CicloDaSemanaProvider({ deps, children }: { deps: PlanoCicloDependencies; children: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const ativa = useTabActive();
  const { plano, posicao, reload } = usePlanoCicloController(deps, semAviso);

  const jaMontou = useRef(false);
  useEffect(() => {
    if (!jaMontou.current) { jaMontou.current = true; return; }
    if (ativa) void reload();
  }, [ativa, reload]);

  const valor = useMemo(() => cicloDaSemana(plano, posicao, t, locale), [plano, posicao, t, locale]);
  return <CicloDaSemanaContext.Provider value={valor}>{children}</CicloDaSemanaContext.Provider>;
}
