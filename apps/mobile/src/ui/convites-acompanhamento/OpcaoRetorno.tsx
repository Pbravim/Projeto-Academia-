import type { ResumoRetornoSessoes } from '@academia/contracts';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLocale } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { conviteText } from './translations';

interface Props {
  retorno: ResumoRetornoSessoes;
  marcado: boolean;
  alternar: () => void;
}

/** Escolha de retorno: só aparece quando há histórico elegível do mesmo personal. */
export function OpcaoRetorno({ retorno, marcado, alternar }: Props) {
  const locale = useLocale();
  const text = conviteText[locale];
  const c = useTheme();
  const styles = makeStyles(c);
  const opcao = text.retornoOpcao(retorno.quantidade);
  const periodo = `${text.retornoPeriodo} ${formatFullDate(new Date(retorno.primeiraConcluidaEm), locale)} · ${
    formatFullDate(new Date(retorno.ultimaConcluidaEm), locale)}`;
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.heading}>{text.retornoTitulo}</Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: marcado }}
        accessibilityLabel={opcao}
        accessibilityHint={periodo}
        onPress={alternar}
        style={({ pressed }) => [styles.option, pressed ? { opacity: c.pressedOpacity } : null]}
      >
        <View style={[styles.check, marcado ? styles.checkOn : null]} importantForAccessibility="no-hide-descendants">
          {marcado ? <Ionicons name="checkmark" size={18} color={c.accentText} /> : null}
        </View>
        <Text style={styles.label}>{opcao}</Text>
      </Pressable>
      <Text style={styles.muted}>{periodo}</Text>
      <Text style={styles.muted}>{text.retornoAjuda}</Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    box: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.cardAlt },
    heading: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
    check: {
      width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.inputBorder,
      alignItems: 'center', justifyContent: 'center', backgroundColor: c.inputBg,
    },
    checkOn: { borderColor: c.accent, backgroundColor: c.accent },
    label: { flex: 1, color: c.textPrimary, fontSize: 16, lineHeight: 22 },
    muted: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
  });
}
