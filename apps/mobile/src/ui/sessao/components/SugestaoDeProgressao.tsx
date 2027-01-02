import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import type { SugestaoProgressao } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import { useLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';

interface Props {
  sugestao: SugestaoProgressao;
  cargaPadrao: number | null;
  onUsar: () => void;
  disabled?: boolean;
}

/** Aviso de aumento de carga (+2,5 kg); o cartão inteiro é o botão "Usar". */
export function SugestaoDeProgressao({ sugestao, cargaPadrao, onUsar, disabled = false }: Props) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const delta = cargaPadrao != null ? sugestao.cargaSugerida - cargaPadrao : 0;
  const carga = delta !== 0
    ? `${delta > 0 ? '+' : ''}${formatNumber(delta, locale)} kg`
    : `${formatNumber(sugestao.cargaSugerida, locale)} kg`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('sessao.detalhe.usarSugestaoA11y', { valor: `${formatNumber(sugestao.cargaSugerida, locale)} kg` })}
      onPress={onUsar}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.chip, pressed ? { opacity: 0.75 } : null, disabled ? { opacity: 0.4 } : null]}
    >
      <Text style={styles.texto}>↑ {carga} — {sugestao.motivo}</Text>
      <Text style={styles.usar}>{t('sessao.detalhe.usarSugestao')}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.accentLight, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: c.accent },
    texto: { flex: 1, color: c.accentInk, fontSize: 13, fontWeight: '700' },
    usar: { color: c.accentInk, fontSize: 15, fontWeight: '800' },
  });
}
