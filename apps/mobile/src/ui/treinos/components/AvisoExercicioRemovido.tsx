import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { RemocaoPendente } from '../hooks/useRemocaoPendente';

/** "Supino saiu do treino · Desfazer", fixo acima das ações do treino enquanto dá para voltar atrás. */
export function AvisoExercicioRemovido({ remocao, onDesfazer }: { remocao: RemocaoPendente; onDesfazer: () => void }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <View testID="exercicio-removido" accessibilityLiveRegion="polite" style={styles.faixa}>
      <View style={styles.aviso}>
        <Text style={styles.texto}>
          {t(remocao.falhou ? 'treinos.detail.exercicioNaoRestaurado' : 'treinos.detail.exercicioRemovido', { nome: exerciseNameLabel(remocao.nome) })}
        </Text>
        <Pressable accessibilityRole="button" onPress={onDesfazer} style={({ pressed }) => [styles.botao, pressed ? styles.pressionado : null]}>
          <Text style={styles.botaoTexto}>{t('treinos.detail.desfazer')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    faixa: { paddingHorizontal: 20, paddingVertical: 8, backgroundColor: c.background },
    aviso: {
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 4, paddingVertical: 4,
      borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    texto: { flex: 1, color: c.textPrimary, fontSize: 14 },
    botao: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
    botaoTexto: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
    pressionado: { opacity: c.pressedOpacity },
  });
}
