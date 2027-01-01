import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

/** Lembrete discreto de que os treinos só existem neste aparelho; leva à seção de backup. */
export function AvisoSemBackup({ onAbrir }: { onAbrir: () => void }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <Pressable
      testID="aviso-sem-backup"
      accessibilityRole="button"
      onPress={onAbrir}
      style={({ pressed }) => [styles.aviso, pressed ? styles.pressed : null]}
    >
      <View style={styles.textos}>
        <Text style={styles.titulo}>{t('perfil.backup.avisoTitulo')}</Text>
        <Text style={styles.texto}>{t('perfil.backup.avisoTexto')}</Text>
      </View>
      <Text style={styles.acao}>{t('perfil.backup.avisoAcao')}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    aviso: {
      flexDirection: 'row', alignItems: 'center', gap: 12,
      paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16,
      backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder,
    },
    pressed: { opacity: 0.7 },
    textos: { flex: 1, gap: 2 },
    titulo: { color: c.textPrimary, fontSize: 13, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 12 },
    acao: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
  });
}
