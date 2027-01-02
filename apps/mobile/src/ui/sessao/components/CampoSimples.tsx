import { useMemo } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '../../shared/theme';
import type { CampoDigitavel } from '../estadoDoFormulario';

import type { EdicaoDaSerie } from './CamposDaSerie';

/** Campo digitado sem − e + (tempo, cardio e repetições no modo seletor). */
export function CampoSimples({ edicao, rotulo, rotuloDoCampo, valor, campo, teclado, placeholder, erro, autoFocus }: {
  edicao: EdicaoDaSerie; rotulo: string; rotuloDoCampo: string; valor: string; campo: CampoDigitavel;
  teclado: 'decimal-pad' | 'number-pad'; placeholder: string; erro: string | null; autoFocus?: boolean;
}) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.campo}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <TextInput
        accessibilityLabel={rotuloDoCampo}
        style={[styles.entrada, erro ? styles.comErro : null]}
        value={valor}
        onChangeText={(texto) => edicao.onMudar(campo, texto)}
        selectTextOnFocus
        keyboardType={teclado}
        placeholder={placeholder}
        placeholderTextColor={c.inputPlaceholder}
        textAlign="center"
        editable={!edicao.bloqueada}
        autoFocus={autoFocus}
      />
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { flexGrow: 1, flexBasis: 120, gap: 6 },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700' },
    entrada: { minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 24, fontWeight: '700' },
    comErro: { borderColor: c.error },
    erro: { color: c.error, fontSize: 13 },
  });
}
