import { type Ref, useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import type { AppLocale } from '../../shared/i18n/core';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import type { ModoDoCampo } from '../estadoDoFormulario';

import { PickerCarousel } from './PickerCarousel';

interface Props {
  rotulo: string;
  rotuloDoCampo: string;
  modo: ModoDoCampo;
  indice: number;
  quantos: number;
  formatarItem: (indice: number) => string;
  onRolar: (indice: number) => void;
  onTrocarModo: () => void;
  valor: string;
  onMudar: (texto: string) => void;
  teclado: 'decimal-pad' | 'number-pad';
  editavel: boolean;
  autoFocus: boolean;
  erro?: string | null;
  campoRef?: Ref<TextInput>;
  /** Os botões ±kg do campo digitado (só a carga tem). */
  ajustes?: { locale: AppLocale; onAjustar: (delta: number) => void };
}

const DELTAS = [-5, -2.5, 2.5, 5] as const;

/** Seletor rolante com "Digitar", ou o campo digitado com "Rolar". */
export function CampoComSeletor(props: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { rotulo, rotuloDoCampo, modo, editavel, erro } = props;
  const troca = t(modo === 'carousel' ? 'sessao.common.digitar' : 'sessao.common.rolar');
  return (
    <View style={styles.coluna}>
      <View style={styles.cabecalho}>
        <Text style={styles.rotulo}>{rotulo}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${troca}: ${rotuloDoCampo}`}
          accessibilityState={{ disabled: !editavel }}
          disabled={!editavel}
          onPress={props.onTrocarModo}
          style={styles.troca}
        >
          <Text style={styles.trocaTexto}>{troca}</Text>
        </Pressable>
      </View>
      {modo === 'carousel' ? (
        <View pointerEvents={editavel ? 'auto' : 'none'} style={editavel ? null : styles.apagado}>
          <PickerCarousel count={props.quantos} selectedIndex={props.indice} onChangeIndex={props.onRolar} formatItem={props.formatarItem} />
        </View>
      ) : (
        <CampoDigitado {...props} />
      )}
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text> : null}
    </View>
  );
}

function CampoDigitado({ rotuloDoCampo, valor, onMudar, teclado, editavel, autoFocus, erro, campoRef, ajustes }: Props) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <>
      <TextInput
        ref={campoRef}
        accessibilityLabel={rotuloDoCampo}
        style={[styles.entrada, erro ? styles.comErro : null]}
        value={valor}
        onChangeText={onMudar}
        selectTextOnFocus
        keyboardType={teclado}
        placeholder="0"
        placeholderTextColor={c.inputPlaceholder}
        textAlign="center"
        editable={editavel}
        autoFocus={autoFocus}
      />
      {ajustes ? (
        <View style={styles.ajustes}>
          {DELTAS.map((delta) => (
            <Pressable
              key={delta}
              accessibilityRole="button"
              disabled={!editavel}
              onPress={() => ajustes.onAjustar(delta)}
              style={({ pressed }) => [styles.ajuste, pressed ? { opacity: c.pressedOpacity } : null]}
            >
              <Text style={styles.ajusteTexto}>{`${delta > 0 ? '+' : ''}${formatNumber(delta, ajustes.locale)}`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    coluna: { flex: 1, gap: 6 },
    cabecalho: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700' },
    troca: { minHeight: 48, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' },
    trocaTexto: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    apagado: { opacity: 0.4 },
    entrada: { minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 24, fontWeight: '700' },
    comErro: { borderColor: c.error },
    ajustes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    ajuste: { flexGrow: 1, minWidth: 48, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
    ajusteTexto: { color: c.textPrimary, fontSize: 13, fontWeight: '700' },
    erro: { color: c.error, fontSize: 13 },
  });
}
