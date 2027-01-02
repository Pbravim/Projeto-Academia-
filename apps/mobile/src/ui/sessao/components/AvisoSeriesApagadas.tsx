import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { useLocale, useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { ExclusaoPendente } from '../hooks/useSeriesApagadas';
import { formatSerieMetric } from '../presenters/segmentosPresentation';

interface Props {
  exclusoes: ExclusaoPendente[] | undefined;
  /** Exercícios abertos na tela — avisos de outros exercícios não aparecem aqui. */
  exercicios: SessaoExercicioComSeries[];
  onDesfazer: ((id: string) => Promise<void>) | undefined;
}

/** Aviso temporário "Série apagada: … · Desfazer", fixo no rodapé da tela do exercício. */
export function AvisoSeriesApagadas({ exclusoes, exercicios, onDesfazer }: Props) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const trackingTypes = new Map(exercicios.map((e) => [e.sessaoExercicio.id, e.sessaoExercicio.trackingTypeSnapshot]));
  const visiveis = (exclusoes ?? []).filter((e) => e.series.some((s) => trackingTypes.has(s.sessaoExercicioId)));
  if (visiveis.length === 0) return null;

  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      {visiveis.map((exclusao) => {
        const texto = exclusao.series
          .map((s) => {
            const metrica = [s, ...(s.segmentos ?? []).map((seg) => ({ ...s, ...seg }))]
              .map((m) => formatSerieMetric(m, trackingTypes.get(s.sessaoExercicioId) ?? 'reps_load', locale))
              .join(' → ');
            return s.observacao ? `${metrica} (${s.observacao})` : metrica;
          })
          .join(' + ');
        return (
          <View key={exclusao.id} style={styles.aviso}>
            <Text style={styles.texto}>
              {t(exclusao.falhou ? 'sessao.desfazer.falhou' : 'sessao.desfazer.apagada', { serie: texto })}
            </Text>
            <Pressable
              onPress={() => { void onDesfazer?.(exclusao.id); }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.botao, pressed ? { opacity: 0.7 } : null]}
            >
              <Text style={styles.botaoText}>{t('sessao.desfazer.botao')}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    container: { backgroundColor: c.background, paddingHorizontal: 20, paddingVertical: 8, gap: 8 },
    aviso: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, paddingHorizontal: 14, paddingVertical: 10 },
    texto: { flex: 1, color: c.textPrimary, fontSize: 14 },
    botao: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    botaoText: { color: c.accentInk, fontSize: 13, fontWeight: '800' },
  });
}
