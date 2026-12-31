import { StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import type { FalhaDeSenha } from '../../application/auth/falhaDeSenha';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { senhaText } from './translations';

export function Campo({ rotulo, apoio, ...campo }: TextInputProps & { rotulo: string; apoio?: string }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.grupo}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <TextInput
        accessibilityLabel={rotulo}
        accessibilityHint={apoio}
        style={styles.campo}
        autoCapitalize="none"
        autoCorrect={false}
        {...campo}
      />
      {apoio ? <Text style={styles.apoio}>{apoio}</Text> : null}
    </View>
  );
}

/** A falha do último envio e o aviso de espera, anunciados pelo leitor de tela. */
export function SituacaoDoEnvio({ enviando, falha }: { enviando: boolean; falha?: FalhaDeSenha | 'trocaSemResposta' }) {
  const text = senhaText[useLocale()];
  const styles = makeStyles(useTheme());
  return (
    <>
      {falha ? <Text accessibilityRole="alert" style={styles.erro}>{text.falhas[falha]}</Text> : null}
      {enviando ? <Text accessibilityLiveRegion="polite" style={styles.apoio}>{text.aguarde}</Text> : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 8 },
    rotulo: { fontSize: 15, color: c.textPrimary },
    apoio: { fontSize: 13, color: c.textSecondary },
    erro: { fontSize: 14, color: c.error },
    campo: {
      minHeight: 48, backgroundColor: c.inputBg, borderWidth: 1, borderColor: c.inputBorder,
      borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: c.inputText, fontSize: 16,
    },
  });
}
