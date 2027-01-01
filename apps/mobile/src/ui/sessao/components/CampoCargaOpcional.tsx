import { useMemo } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  value: string;
  onChangeText: (texto: string) => void;
  editable: boolean;
}

/** Carga de quem pode usar peso, elástico ou cabo sem ser obrigado: vazio é "sem carga" (#286). */
export function CampoCargaOpcional({ value, onChangeText, editable }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.campo}>
      <Text style={styles.rotulo}>{t('sessao.common.cargaOpcionalLabel')}</Text>
      <TextInput
        accessibilityLabel={t('sessao.common.cargaOpcionalLabel')}
        style={styles.entrada}
        value={value}
        onChangeText={onChangeText}
        selectTextOnFocus
        keyboardType="decimal-pad"
        placeholder={t('sessao.common.cargaOpcionalPlaceholder')}
        placeholderTextColor={c.inputPlaceholder}
        textAlign="center"
        editable={editable}
      />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { gap: 8 },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    entrada: { minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 22, fontWeight: '700' },
  });
}
