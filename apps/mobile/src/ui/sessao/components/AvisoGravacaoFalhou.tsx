import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  /** Exercícios com série não gravada; vazio não mostra nada. */
  nomes: string[];
  onFechar: () => void;
}

/** Uma gravação falhou depois que a pessoa saiu do exercício: o aviso diz qual, em qualquer tela da sessão. */
export function AvisoGravacaoFalhou({ nomes, onFechar }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  if (nomes.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.aviso}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>
          {t('sessao.errors.seriesNaoGravadas', { nomes: nomes.map((nome) => exerciseNameLabel(nome)).join(' + ') })}
        </Text>
        <Pressable onPress={onFechar} accessibilityRole="button" style={({ pressed }) => [styles.botao, pressed ? { opacity: 0.7 } : null]}>
          <Text style={styles.botaoText}>{t('sessao.errors.entendi')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    container: { backgroundColor: c.background, paddingHorizontal: 20, paddingVertical: 8 },
    aviso: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.error, paddingHorizontal: 14, paddingVertical: 10 },
    texto: { flex: 1, color: c.error, fontSize: 14, fontWeight: '600' },
    botao: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
    botaoText: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
  });
}
