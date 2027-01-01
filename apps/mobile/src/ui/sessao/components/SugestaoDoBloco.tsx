import { useContext, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { sessoesAnterioresDoExercicio } from '../../../domain/progressao/sessoesAnteriores';
import { sugerirPeloBloco } from '../../../domain/progressao/sugestaoDoBloco';
import { type AppLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { RegraDoBlocoContext } from '../../shared/regraDoBloco';
import { useTheme } from '../../shared/theme';
import { KG_VALUES } from '../cargaValues';

import { SessaoProgressaoContext } from './SessaoProgressaoContext';

interface Props {
  sessaoExercicioId: string;
  repeticoes: number | null;
  repeticoesMax: number | null;
  locale: AppLocale;
}

/**
 * Carga e repetições a tentar hoje, pela regra do bloco e pela última sessão.
 * É só sugestão: nada é preenchido no registro da série.
 */
export function SugestaoDoBloco({ sessaoExercicioId, repeticoes, repeticoesMax, locale }: Props) {
  const regra = useContext(RegraDoBlocoContext);
  const historico = useContext(SessaoProgressaoContext)?.get(sessaoExercicioId);
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const sugestao = useMemo(() => {
    if (!regra || !historico) return null;
    const [ultima] = sessoesAnterioresDoExercicio(historico, 1);
    return sugerirPeloBloco(regra, ultima?.series ?? null, { repeticoes, repeticoesMax }, KG_VALUES);
  }, [regra, historico, repeticoes, repeticoesMax]);
  if (!sugestao) return null;

  const kg = (valor: number) => formatNumber(valor, locale);
  return (
    <View style={styles.caixa} testID="sugestao-do-bloco">
      <Text style={styles.rotulo}>{t('plano.sessao.sugestao')}</Text>
      <Text style={styles.valor}>{t('plano.sessao.sugestaoValor', { carga: kg(sugestao.cargaKg), reps: sugestao.repeticoes })}</Text>
      <Text style={styles.motivo}>
        {t(`plano.sessao.sugestaoMotivo.${sugestao.tipo}`, { carga: kg(sugestao.cargaAnteriorKg), reps: sugestao.repeticoes })}
      </Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    caixa: { backgroundColor: c.cardAlt, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
    rotulo: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    valor: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    motivo: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
  });
}
