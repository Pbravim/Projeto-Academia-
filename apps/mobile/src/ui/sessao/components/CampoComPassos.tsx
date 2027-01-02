import { type Ref, useMemo } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '../../shared/theme';

/** Altura de uma linha do rótulo na escala de fonte normal; ela cresce junto com a fonte do aparelho. */
export const ALTURA_DO_ROTULO = 16;

interface Props {
  /** Rótulo visível, com a unidade: "Carga (kg)". */
  rotulo: string;
  rotuloDoCampo: string;
  rotuloMenos: string;
  rotuloMais: string;
  valor: string;
  onMudar: (texto: string) => void;
  onPasso: (direcao: 1 | -1) => void;
  teclado: 'decimal-pad' | 'number-pad';
  editavel: boolean;
  erro?: string | null;
  campoRef?: Ref<TextInput>;
  larguraDoValor: number;
  /** Ocupa a linha inteira (campos empilhados). */
  esticado: boolean;
  onMedirRotulo?: (evento: LayoutChangeEvent) => void;
}

/** Campo numérico com − e + de 48 dp; o valor do meio também é digitável. */
export function CampoComPassos({
  rotulo, rotuloDoCampo, rotuloMenos, rotuloMais, valor, onMudar, onPasso, teclado, editavel, erro, campoRef,
  larguraDoValor, esticado, onMedirRotulo,
}: Props) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const botao = (sinal: string, nome: string, direcao: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={nome}
      accessibilityState={{ disabled: !editavel }}
      disabled={!editavel}
      onPress={() => onPasso(direcao)}
      style={({ pressed }) => [styles.botao, pressed ? { opacity: c.pressedOpacity } : null, editavel ? null : styles.apagado]}
    >
      <Text style={styles.sinal}>{sinal}</Text>
    </Pressable>
  );
  return (
    <View style={styles.coluna}>
      <Text onLayout={onMedirRotulo} style={styles.rotulo}>{rotulo}</Text>
      <View style={styles.linha}>
        {botao('−', rotuloMenos, -1)}
        <TextInput
          ref={campoRef}
          accessibilityLabel={rotuloDoCampo}
          style={[styles.valor, esticado ? styles.valorEsticado : { width: larguraDoValor }, erro ? styles.comErro : null]}
          value={valor}
          onChangeText={onMudar}
          selectTextOnFocus
          keyboardType={teclado}
          placeholder="0"
          placeholderTextColor={c.inputPlaceholder}
          textAlign="center"
          editable={editavel}
        />
        {botao('+', rotuloMais, 1)}
      </View>
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    coluna: { gap: 6 },
    rotulo: { color: c.textSecondary, fontSize: 12, lineHeight: ALTURA_DO_ROTULO, fontWeight: '700' },
    linha: { flexDirection: 'row', alignItems: 'stretch' },
    botao: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
    sinal: { color: c.textPrimary, fontSize: 24, fontWeight: '700' },
    apagado: { opacity: 0.4 },
    valor: { minHeight: 48, paddingHorizontal: 0, paddingVertical: 0, borderBottomWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
    valorEsticado: { flex: 1 },
    comErro: { borderWidth: 1, borderBottomWidth: 1, borderColor: c.error },
    erro: { color: c.error, fontSize: 13 },
  });
}
