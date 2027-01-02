import { type Ref, useMemo } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '../../shared/theme';

import { BotaoDePasso } from './BotaoDePasso';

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
  /** A mensagem fica com quem chama, fora da coluna; o campo mantém a borda e ganha o "!". */
  erroFora?: boolean;
  campoRef?: Ref<TextInput>;
  larguraDoValor: number;
  /** Ocupa a linha inteira (campos empilhados). */
  esticado: boolean;
  onMedirRotulo?: (evento: LayoutChangeEvent) => void;
}

/** Campo numérico com − e + de 48 dp; o valor do meio também é digitável. */
export function CampoComPassos({
  rotulo, rotuloDoCampo, rotuloMenos, rotuloMais, valor, onMudar, onPasso, teclado, editavel, erro, campoRef,
  larguraDoValor, esticado, onMedirRotulo, erroFora = false,
}: Props) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const botao = (sinal: string, nome: string, direcao: 1 | -1) => (
    <BotaoDePasso sinal={sinal} rotulo={nome} editavel={editavel} onPress={() => onPasso(direcao)} />
  );
  return (
    <View style={styles.coluna}>
      <View style={styles.cabecalho}>
        <Text onLayout={onMedirRotulo} style={styles.rotulo}>{rotulo}</Text>
        {erro && erroFora ? (
          <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.marca}>!</Text>
        ) : null}
      </View>
      <View style={styles.linha}>
        {botao('−', rotuloMenos, -1)}
        <TextInput
          ref={campoRef}
          accessibilityLabel={rotuloDoCampo}
          accessibilityHint={erro ?? undefined}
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
      {erroFora ? null : <MensagemDeErro texto={erro} />}
    </View>
  );
}

/** O texto do erro, anunciado pelo leitor de tela. */
export function MensagemDeErro({ texto }: { texto?: string | null }) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return texto ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{texto}</Text> : null;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    coluna: { gap: 6 },
    rotulo: { color: c.textSecondary, fontSize: 12, lineHeight: ALTURA_DO_ROTULO, fontWeight: '700' },
    cabecalho: { flexDirection: 'row', gap: 6 },
    marca: { color: c.error, fontSize: 12, lineHeight: ALTURA_DO_ROTULO, fontWeight: '800' },
    linha: { flexDirection: 'row', alignItems: 'stretch' },
    valor: { minHeight: 48, paddingHorizontal: 0, paddingVertical: 0, borderBottomWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
    valorEsticado: { flex: 1 },
    comErro: { borderWidth: 1, borderBottomWidth: 1, borderColor: c.error },
    erro: { color: c.error, fontSize: 13 },
  });
}
