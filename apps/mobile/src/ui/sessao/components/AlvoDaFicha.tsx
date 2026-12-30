import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { formatFaixa } from '../../treinos/presenters/faixaReps';

interface Props {
  repeticoes: number | null;
  repeticoesMax: number | null;
  rirAlvo: number | null;
}

/**
 * Faixa de repetições e esforço alvo que a ficha pede, durante a série.
 * Só aparece quando a ficha tem faixa ou esforço: valor único já está no restante da tela.
 */
export function AlvoDaFicha({ repeticoes, repeticoesMax, rirAlvo }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const temFaixa = repeticoes != null && repeticoesMax != null && repeticoesMax > repeticoes;
  if (!temFaixa && rirAlvo == null) return null;

  const partes: string[] = [];
  if (repeticoes != null) partes.push(t('plano.sessao.alvoReps', { faixa: formatFaixa(repeticoes, repeticoesMax) }));
  if (rirAlvo != null) partes.push(rirAlvo === 0 ? t('plano.sessao.alvoRirZero') : t('plano.sessao.alvoRir', { count: rirAlvo }));

  return (
    <View style={styles.caixa} testID="alvo-da-ficha">
      <Text style={styles.rotulo}>{t('plano.sessao.alvo')}</Text>
      <Text style={styles.alvo}>{partes.join(' · ')}</Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    caixa: { backgroundColor: c.cardAlt, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
    rotulo: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    alvo: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
  });
}
