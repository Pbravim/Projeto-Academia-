import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type AppLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import { useSugestaoDoBloco } from '../hooks/useSugestaoDoBloco';

interface Props {
  sessaoExercicioId: string;
  repeticoes: number | null;
  repeticoesMax: number | null;
  locale: AppLocale;
  /** Sem ele, não há botão "Usar". */
  onUsar?: (cargaKg: number, repeticoes: number) => void;
  /** Enquanto uma série é gravada, "Usar" não mexe no formulário. */
  disabled?: boolean;
}

/**
 * Carga e repetições a tentar hoje, pela regra do bloco e pela última sessão.
 * É só sugestão: o registro da série só é preenchido se a pessoa tocar em "Usar".
 */
export function SugestaoDoBloco({ sessaoExercicioId, repeticoes, repeticoesMax, locale, onUsar, disabled = false }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const sugestao = useSugestaoDoBloco(sessaoExercicioId, repeticoes, repeticoesMax);
  if (!sugestao) return null;

  const kg = (valor: number) => formatNumber(valor, locale);
  const valor = t('plano.sessao.sugestaoValor', { carga: kg(sugestao.cargaKg), reps: sugestao.repeticoes });
  return (
    <View style={styles.caixa} testID="sugestao-do-bloco">
      <Text style={styles.rotulo}>{t('plano.sessao.sugestao')}</Text>
      <Text style={styles.valor}>{valor}</Text>
      <Text style={styles.motivo}>
        {t(`plano.sessao.sugestaoMotivo.${sugestao.tipo}`, { carga: kg(sugestao.cargaAnteriorKg), reps: sugestao.repeticoes })}
      </Text>
      {onUsar ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('sessao.detalhe.usarSugestaoA11y', { valor })}
          onPress={() => onUsar(sugestao.cargaKg, sugestao.repeticoes)}
          disabled={disabled}
          accessibilityState={{ disabled }}
          style={({ pressed }) => [styles.usar, pressed ? { opacity: 0.75 } : null, disabled ? { opacity: 0.4 } : null]}
        >
          <Text style={styles.usarTexto}>{t('sessao.detalhe.usarSugestao')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    caixa: { backgroundColor: c.cardAlt, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
    rotulo: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    valor: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    motivo: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    usar: { minHeight: 48, marginTop: 6, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    usarTexto: { color: c.accentText, fontSize: 15, fontWeight: '800' },
  });
}
