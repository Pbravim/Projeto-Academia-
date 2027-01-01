import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

export interface BuscaDoCatalogo {
  texto: string;
  setTexto: (texto: string) => void;
  /** Campo em foco ou com texto: a tela recolhe o que fica entre ele e os resultados. */
  ativa: boolean;
  /** Apaga o texto e tira o foco. */
  sair: () => void;
  campo: { inputRef: RefObject<TextInput | null>; onFocus: () => void; onBlur: () => void };
}

export function useBuscaDoCatalogo(): BuscaDoCatalogo {
  const [texto, setTexto] = useState('');
  const [focada, setFocada] = useState(false);
  const inputRef = useRef<TextInput>(null);

  // No Android, fechar o teclado pelo voltar não tira o foco do campo: sem
  // isto, a tela ficaria recolhida com a busca vazia.
  useEffect(() => {
    if (!focada) return undefined;
    const sub = Keyboard.addListener('keyboardDidHide', () => inputRef.current?.blur());
    return () => sub.remove();
  }, [focada]);

  const onFocus = useCallback(() => setFocada(true), []);
  const onBlur = useCallback(() => setFocada(false), []);
  const sair = useCallback(() => {
    setTexto('');
    inputRef.current?.blur();
  }, []);

  return { texto, setTexto, ativa: focada || texto.length > 0, sair, campo: { inputRef, onFocus, onBlur } };
}

/** Campo de busca do catálogo, com botão de limpar. */
export function CampoDeBusca({ busca }: { busca: BuscaDoCatalogo }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { inputRef, onFocus, onBlur } = busca.campo;
  return (
    <View style={styles.caixa}>
      <TextInput
        ref={inputRef}
        style={styles.entrada}
        accessibilityLabel={t('exercises.catalog.searchPlaceholder')}
        placeholder={t('exercises.catalog.searchPlaceholder')}
        placeholderTextColor={c.inputPlaceholder}
        value={busca.texto}
        onChangeText={busca.setTexto}
        onFocus={onFocus}
        onBlur={onBlur}
        returnKeyType="search"
      />
      {busca.texto.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('exercises.catalog.clearSearch')}
          onPress={() => busca.setTexto('')}
          style={({ pressed }) => [styles.limpar, pressed ? { opacity: c.pressedOpacity } : null]}
        >
          <Text style={styles.limparIcone}>✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    caixa: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.inputBorder,
      backgroundColor: c.card,
    },
    entrada: { flex: 1, minHeight: 46, paddingHorizontal: 14, color: c.inputText, fontSize: 14 },
    limpar: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    limparIcone: { color: c.textSecondary, fontSize: 16, fontWeight: '700' },
  });
}
