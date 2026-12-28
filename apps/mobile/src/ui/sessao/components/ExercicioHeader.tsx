import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { muscleGroupLabel } from '../../exercises/muscleGroupLabel';
import { useT } from '../../shared/i18n';
import { useLocale } from '../../shared/i18n/localeContext';
import { useTheme } from '../../shared/theme';

interface Props {
  sessaoExercicio: SessaoExercicioPrimitives;
  onBack: () => void;
  onAbrirSubstituicao: (id: string) => Promise<void>;
  onToggleRealizado: (id: string) => Promise<void>;
}

/** Cabeçalho do exercício: o nome ocupa a própria linha; as ações ficam na linha de baixo (#165). */
export function ExercicioHeader({ sessaoExercicio, onBack, onAbrirSubstituicao, onToggleRealizado }: Props) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { realizado } = sessaoExercicio;

  return (
    <View style={styles.header}>
      <View testID="cabecalho-titulo" style={styles.tituloRow}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed ? { opacity: 0.6 } : null]}>
          <Text style={styles.backBtnText}>←</Text>
        </Pressable>
        <View style={styles.headerMeta}>
          <Text style={styles.headerTitle} numberOfLines={2}>{sessaoExercicio.nomeSnapshot}</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {muscleGroupLabel(sessaoExercicio.grupoMuscularSnapshot, locale)}
            {sessaoExercicio.equipamentoSnapshot ? ` · ${sessaoExercicio.equipamentoSnapshot}` : ''}
          </Text>
          {sessaoExercicio.nomeOriginalSnapshot ? (
            <Text style={styles.substituicaoBadge} numberOfLines={1}>
              ↔ {sessaoExercicio.nomeOriginalSnapshot}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.acoesRow}>
        {!realizado ? (
          <Pressable
            onPress={() => { void onAbrirSubstituicao(sessaoExercicio.id); }}
            style={({ pressed }) => [styles.substituirBtn, pressed ? { opacity: 0.7 } : null]}
          >
            <Text style={styles.substituirBtnText}>{t('sessao.common.trocarExercicio')}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => { void onToggleRealizado(sessaoExercicio.id); }}
          style={[styles.finalizadoToggle, realizado ? styles.finalizadoToggleOn : styles.finalizadoToggleOff]}
        >
          <Text style={[styles.finalizadoToggleText, realizado ? styles.finalizadoToggleTextOn : styles.finalizadoToggleTextOff]}>
            {realizado ? t('sessao.common.retomar') : t('sessao.common.finalizar')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    header: { gap: 8 },
    tituloRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    acoesRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
    backBtn: { padding: 6 },
    backBtnText: { color: c.accentInk, fontSize: 20, fontWeight: '700', lineHeight: 22 },
    headerMeta: { flex: 1, gap: 2 },
    headerTitle: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
    headerSubtitle: { color: c.textSecondary, fontSize: 12 },
    substituicaoBadge: { color: c.accentInk, fontSize: 11, fontWeight: '600' },
    substituirBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    substituirBtnText: { color: c.accentInk, fontSize: 11, fontWeight: '700' },
    finalizadoToggle: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
    finalizadoToggleOff: { backgroundColor: c.hero },
    finalizadoToggleOn: { backgroundColor: c.cardAlt },
    finalizadoToggleText: { fontSize: 12, fontWeight: '700' },
    finalizadoToggleTextOff: { color: c.heroText },
    finalizadoToggleTextOn: { color: c.textSecondary },
  });
}
