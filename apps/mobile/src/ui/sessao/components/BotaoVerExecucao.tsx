import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { midiaAtiva } from '../../exercises/midiaAtiva';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  mediaOnline: string | null;
  mediaLocal: string | null;
  aberto: boolean;
  onPress: () => void;
}

/** "Ver execução"; sem mídia, não mostra nada (#315). */
export function BotaoVerExecucao({ mediaOnline, mediaLocal, aberto, onPress }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  // Consulta o arquivo no disco: só quando a mídia muda.
  const temMidia = useMemo(() => Boolean(midiaAtiva(mediaOnline, mediaLocal)), [mediaOnline, mediaLocal]);
  if (!temMidia) return null;

  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.botao, pressed ? { opacity: 0.7 } : null]}>
      <Text style={styles.icone}>{aberto ? '✕' : '▶'}</Text>
      <Text style={styles.texto}>{aberto ? t('sessao.common.fechar') : t('sessao.detalhe.verExecucao')}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    botao: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    icone: { color: c.accentInk, fontSize: 10, fontWeight: '800' },
    texto: { color: c.accentInk, fontSize: 11, fontWeight: '700' },
  });
}
