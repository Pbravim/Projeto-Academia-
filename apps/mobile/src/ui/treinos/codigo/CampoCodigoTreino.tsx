import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

import type { CodigosTreinoDaTela } from './tipos';
import { useBuscarPorCodigo } from './useBuscarPorCodigo';

const SEM_CONTA = 'treinos.codigo.erros.sem_conta';

interface Props {
  codigos: CodigosTreinoDaTela;
  onDocumento: (conteudo: string) => unknown;
  codigoInicial?: string;
}

export function CampoCodigoTreino({ codigos, onDocumento, codigoInicial }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { codigo, erro, buscando, conectado, onChangeCodigo, buscar } = useBuscarPorCodigo(codigos, onDocumento, codigoInicial);

  return (
    <View style={styles.card}>
      <Text style={styles.label}>{t('treinos.codigo.tenhoUmCodigo')}</Text>
      <TextInput
        style={styles.input}
        placeholder={t('treinos.codigo.placeholder')}
        placeholderTextColor={c.inputPlaceholder}
        value={codigo}
        onChangeText={onChangeCodigo}
        onSubmitEditing={() => { void buscar(); }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={20}
        returnKeyType="search"
        accessibilityLabel={t('treinos.codigo.tenhoUmCodigo')}
      />
      {erro ? <Text accessibilityLiveRegion="polite" style={styles.erro}>{t(erro)}</Text> : null}
      <Pressable
        onPress={() => { void buscar(); }}
        disabled={buscando || !codigo.trim()}
        accessibilityRole="button"
        style={[styles.botao, buscando || !codigo.trim() ? styles.inativo : null]}
      >
        <Text style={styles.botaoTexto}>{t(buscando ? 'treinos.codigo.buscando' : 'treinos.codigo.buscar')}</Text>
      </Pressable>
      {!conectado && erro !== SEM_CONTA ? <Text style={styles.ajuda}>{t(SEM_CONTA)}</Text> : null}
      {!conectado || erro === SEM_CONTA ? codigos.entrada?.(conectado) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    label: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    input: {
      height: 46, borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg,
      paddingHorizontal: 14, color: c.inputText, fontSize: 18, fontWeight: '700', letterSpacing: 2,
    },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
    ajuda: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    botao: { minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    botaoTexto: { color: c.accentText, fontSize: 14, fontWeight: '800' },
    inativo: { opacity: 0.6 },
  });
}
