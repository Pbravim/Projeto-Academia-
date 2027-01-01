import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { MetodoExercicio } from '../../../domain/treinos/entities/TreinoExercicio';
import { metadataLabel } from '../../exercises/exerciseMetadataLabels';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupLabel, muscleGroupsLabel } from '../../exercises/muscleGroupLabel';
import { resolveThumbSource, resolveThumbSourceOrPlaceholder } from '../../shared/exerciseMedia';
import { useT } from '../../shared/i18n';
import { useLocale } from '../../shared/i18n/localeContext';
import { useTheme } from '../../shared/theme';
import { ATALHOS_DESCANSO, formatDescanso, resumoPrescricao } from '../presenters/resumoPrescricao';

function useTecnicas(): { value: Exclude<MetodoExercicio, 'normal'>; label: string; color: string }[] {
  const t = useT();
  return [
    { value: 'drop_set',   label: t('treinos.card.tecnica.dropSet'),  color: '#9333ea' },
    { value: 'piramide',   label: t('treinos.card.tecnica.piramide'),  color: '#d97706' },
    { value: 'rest_pause', label: t('treinos.card.tecnica.restPause'), color: '#e11d48' },
  ];
}

interface Props {
  item: {
    treinoExercicioId: string;
    exercicioId: string;
    name: string;
    groupMuscle: string;
    category: string;
    ordem: number;
    isFirst: boolean;
    isLast: boolean;
    metodo: MetodoExercicio;
    grupoId: string | null;
    mediaOnline?: string | null;
    mediaLocal?: string | null;
  };
  seriesRecomendadas: number | null;
  execucoesRecomendadas: number | null;
  cargaPadrao: number | null;
  tempoDescansoSegundos: number | null;
  /** Teto da faixa de repetições e esforço alvo (A3); sem `onChangeFaixa` os campos não aparecem. */
  execucoesMaximas?: number | null;
  rirAlvo?: number | null;
  onChangeFaixa?: (max: string, rir: string) => void;
  // When true: this card is inside a group — series+descanso are handled at group level
  inGroup?: boolean;
  isFirstInGroup?: boolean;
  isLastInGroup?: boolean;
  alternativas: ExercisePrimitives[];
  canVincular: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveUpInGroup?: () => void;
  onMoveDownInGroup?: () => void;
  onDesvincular: () => void;
  onChangeRecs: (series: string, execucoes: string, carga: string, descanso: string) => void;
  onUpdateMetodo: (metodo: MetodoExercicio) => Promise<void>;
  onVincular: () => Promise<void>;
  onSairDoGrupo: (() => Promise<void>) | null;
  onOpenSubstitutoPicker: () => void;
  onRemoveAlternativa: (alternativaId: string) => void;
  onViewMedia: () => void;
}

/**
 * Os botões são pequenos para sobrar largura para o nome (ver `row`); a folga completa 44 dp
 * de toque sem que dois vizinhos disputem o mesmo ponto.
 */
const FOLGA = {
  subir: { top: 8, bottom: 8, left: 14, right: 2 },
  descer: { top: 8, bottom: 8, left: 2, right: 14 },
  remover: { top: 8, bottom: 8, left: 2, right: 14 },
  subirNoGrupo: { top: 8, bottom: 1, left: 10, right: 6 },
  descerNoGrupo: { top: 1, bottom: 8, left: 10, right: 6 },
};

export function ExercicioCardTreino({
  item,
  seriesRecomendadas,
  execucoesRecomendadas,
  cargaPadrao,
  tempoDescansoSegundos,
  execucoesMaximas,
  rirAlvo,
  onChangeFaixa,
  inGroup = false,
  isFirstInGroup = false,
  isLastInGroup = false,
  alternativas,
  canVincular,
  onMoveUp,
  onMoveDown,
  onMoveUpInGroup,
  onMoveDownInGroup,
  onDesvincular,
  onChangeRecs,
  onUpdateMetodo,
  onVincular,
  onSairDoGrupo,
  onOpenSubstitutoPicker,
  onRemoveAlternativa,
  onViewMedia,
}: Props) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const TECNICAS = useTecnicas();
  const styles = useMemo(() => makeStyles(c), [c]);

  const [seriesText,   setSeriesText]   = useState(seriesRecomendadas   != null ? String(seriesRecomendadas)   : '');
  const [execText,     setExecText]     = useState(execucoesRecomendadas != null ? String(execucoesRecomendadas) : '');
  const [cargaText,    setCargaText]    = useState(cargaPadrao           != null ? String(cargaPadrao)           : '');
  const [descansoText, setDescansoText] = useState(tempoDescansoSegundos != null ? String(tempoDescansoSegundos) : '');
  const [maxText, setMaxText] = useState(execucoesMaximas != null ? String(execucoesMaximas) : '');
  const [rirText, setRirText] = useState(rirAlvo != null ? String(rirAlvo) : '');

  // Recolhido por padrão: com tudo aberto cada exercício ocupava quase uma tela
  // e o treino inteiro virava uma rolagem longa.
  const [aberto, setAberto] = useState(false);
  const resumo = resumoPrescricao(
    { series: seriesText, repeticoes: execText, carga: cargaText, descanso: descansoText, repeticoesMax: maxText, rir: rirText }, locale, inGroup,
  );

  const tecnicaAtiva = TECNICAS.find((tec) => tec.value === item.metodo);
  const isNormal = item.metodo === 'normal';
  const nome = exerciseNameLabel(item.name);
  const gifSource = resolveThumbSource(item.mediaLocal, item.exercicioId);

  function toggleTecnica(value: Exclude<MetodoExercicio, 'normal'>) {
    void onUpdateMetodo(item.metodo === value ? 'normal' : value);
  }

  return (
    <View style={styles.card}>

      {/* ── Nome + ações ── */}
      <View style={styles.row}>
        {/* Within-group reorder arrows (left side) */}
        {inGroup ? (
          <View style={styles.groupArrows}>
            <Pressable onPress={onMoveUpInGroup} disabled={isFirstInGroup} hitSlop={FOLGA.subirNoGrupo}
              accessibilityRole="button" accessibilityLabel={t('treinos.card.moverCima', { nome })}
              style={[styles.groupArrowBtn, isFirstInGroup ? styles.dimmed : null]}>
              <Text style={styles.groupArrowText}>↑</Text>
            </Pressable>
            <Pressable onPress={onMoveDownInGroup} disabled={isLastInGroup} hitSlop={FOLGA.descerNoGrupo}
              accessibilityRole="button" accessibilityLabel={t('treinos.card.moverBaixo', { nome })}
              style={[styles.groupArrowBtn, isLastInGroup ? styles.dimmed : null]}>
              <Text style={styles.groupArrowText}>↓</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={[styles.ordem, tecnicaAtiva ? { color: tecnicaAtiva.color } : null]}>
          {item.ordem}
        </Text>

        <Pressable onPress={onViewMedia} hitSlop={4} style={styles.thumbnailWrap} disabled={!gifSource}>
          <Image source={resolveThumbSourceOrPlaceholder(item.mediaLocal, item.exercicioId)} style={styles.thumbnail} contentFit="cover" autoplay={false} recyclingKey={item.treinoExercicioId} cachePolicy="memory-disk" />
          {gifSource ? (
            <View style={styles.thumbnailOverlay}>
              <Text style={styles.thumbnailPlayIcon}>▶</Text>
            </View>
          ) : null}
        </Pressable>

        <View style={styles.nameBlock}>
          <Text style={styles.name}>{nome}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {muscleGroupLabel(item.groupMuscle, locale)}{item.category ? ` · ${metadataLabel('category', item.category, locale)}` : ''}
          </Text>
        </View>

        {/* Block-level reorder (right side, only for standalone exercises) */}
        <View style={styles.actions}>
          {!inGroup ? (
            <>
              <Pressable onPress={onMoveUp} disabled={item.isFirst} hitSlop={FOLGA.subir}
                accessibilityRole="button" accessibilityLabel={t('treinos.card.moverCima', { nome })}
                style={[styles.iconBtn, item.isFirst ? styles.dimmed : null]}>
                <Text style={styles.iconBtnText}>↑</Text>
              </Pressable>
              <Pressable onPress={onMoveDown} disabled={item.isLast} hitSlop={FOLGA.descer}
                accessibilityRole="button" accessibilityLabel={t('treinos.card.moverBaixo', { nome })}
                style={[styles.iconBtn, item.isLast ? styles.dimmed : null]}>
                <Text style={styles.iconBtnText}>↓</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable onPress={onDesvincular} hitSlop={FOLGA.remover}
            accessibilityRole="button" accessibilityLabel={t('treinos.card.remover', { nome })}
            style={({ pressed }) => [styles.removeBtn, pressed ? { opacity: 0.5 } : null]}>
            <Text style={styles.removeBtnText}>✕</Text>
          </Pressable>
        </View>
      </View>

      {/* ── Resumo da prescrição: toque para abrir/fechar a edição ── */}
      <Pressable
        testID={`resumo-${item.treinoExercicioId}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: aberto }}
        accessibilityLabel={t(aberto ? 'treinos.card.recolher' : 'treinos.card.editar')}
        onPress={() => setAberto((v) => !v)}
        style={({ pressed }) => [styles.resumoRow, pressed ? { opacity: 0.7 } : null]}
      >
        <Text style={[styles.resumoText, !resumo ? styles.resumoVazio : null]} numberOfLines={1}>
          {[resumo ?? t('treinos.card.semPrescricao'), tecnicaAtiva?.label].filter(Boolean).join(' · ')}
        </Text>
        <Text style={styles.resumoAcao}>{t(aberto ? 'treinos.card.recolher' : 'treinos.card.editar')}</Text>
      </Pressable>

      {aberto ? (
      <>
      {/* ── Técnica de série (toggle chips) ── */}
      <View style={styles.tecnicaRow}>
        <Pressable
          onPress={() => { void onUpdateMetodo('normal'); }}
          style={[styles.tecnicaChip, isNormal ? styles.tecnicaChipNormal : null]}
        >
          <Text style={[styles.tecnicaText, isNormal ? styles.tecnicaTextNormal : null]} numberOfLines={1} adjustsFontSizeToFit>
            {t('treinos.card.tecnica.normal')}
          </Text>
        </Pressable>
        {TECNICAS.map((tec) => {
          const active = item.metodo === tec.value;
          return (
            <Pressable
              key={tec.value}
              onPress={() => toggleTecnica(tec.value)}
              style={[styles.tecnicaChip, active ? { backgroundColor: tec.color, borderColor: tec.color } : null]}
            >
              <Text style={[styles.tecnicaText, active ? styles.tecnicaTextActive : null]} numberOfLines={1} adjustsFontSizeToFit>
                {tec.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* ── Recomendações ── */}
      {inGroup ? (
        // Inside a group: only Reps + Carga (Series/Rest are at group level)
        <View style={styles.recsRow}>
          <View style={styles.recCellHalf}>
            <Text style={styles.recLabel}>{t('treinos.rec.reps')}</Text>
            <TextInput
              style={styles.recInput}
              value={execText}
              onChangeText={(v) => { setExecText(v); onChangeRecs(seriesText, v, cargaText, descansoText); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          <View style={styles.recCellHalf}>
            <Text style={styles.recLabel}>{t('treinos.rec.cargaKg')}</Text>
            <TextInput
              style={styles.recInput}
              value={cargaText}
              onChangeText={(v) => { setCargaText(v); onChangeRecs(seriesText, execText, v, descansoText); }}
              keyboardType="decimal-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
        </View>
      ) : null}
      {inGroup && onChangeFaixa ? (
        <View style={styles.recsRow}>
          <View style={styles.recCellHalf}>
            <Text style={styles.recLabel}>{t('treinos.rec.repsMax')}</Text>
            <TextInput
              style={styles.recInput} testID="rec-reps-max"
              value={maxText}
              onChangeText={(v) => { setMaxText(v); onChangeFaixa?.(v, rirText); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          <View style={styles.recCellHalf}>
            <Text style={styles.recLabel}>{t('treinos.rec.rir')}</Text>
            <TextInput
              style={styles.recInput} testID="rec-rir"
              value={rirText}
              onChangeText={(v) => { setRirText(v); onChangeFaixa?.(maxText, v); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder} maxLength={1}
            />
          </View>
        </View>
      ) : null}
      {inGroup ? null : (
        // Standalone: full 2×2 grid
        <View style={styles.recsGrid}>
          <View style={styles.recCell}>
            <Text style={styles.recLabel}>{t('treinos.rec.series')}</Text>
            <TextInput
              style={styles.recInput}
              value={seriesText}
              onChangeText={(v) => { setSeriesText(v); onChangeRecs(v, execText, cargaText, descansoText); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          <View style={styles.recCell}>
            <Text style={styles.recLabel}>{t('treinos.rec.reps')}</Text>
            <TextInput
              style={styles.recInput}
              value={execText}
              onChangeText={(v) => { setExecText(v); onChangeRecs(seriesText, v, cargaText, descansoText); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          {onChangeFaixa ? (
            <>
            <View style={styles.recCell}>
              <Text style={styles.recLabel}>{t('treinos.rec.repsMax')}</Text>
              <TextInput
                style={styles.recInput} testID="rec-reps-max"
                value={maxText}
                onChangeText={(v) => { setMaxText(v); onChangeFaixa?.(v, rirText); }}
                keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
              />
            </View>
            <View style={styles.recCell}>
              <Text style={styles.recLabel}>{t('treinos.rec.rir')}</Text>
              <TextInput
                style={styles.recInput} testID="rec-rir"
                value={rirText}
                onChangeText={(v) => { setRirText(v); onChangeFaixa?.(maxText, v); }}
                keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder} maxLength={1}
              />
            </View>
            </>
          ) : null}
          <View style={styles.recCell}>
            <Text style={styles.recLabel}>{t('treinos.rec.cargaKg')}</Text>
            <TextInput
              style={styles.recInput}
              value={cargaText}
              onChangeText={(v) => { setCargaText(v); onChangeRecs(seriesText, execText, v, descansoText); }}
              keyboardType="decimal-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          <View style={styles.recCell}>
            <Text style={styles.recLabel}>{t('treinos.rec.descansoS')}</Text>
            <TextInput
              style={styles.recInput}
              value={descansoText}
              onChangeText={(v) => { setDescansoText(v); onChangeRecs(seriesText, execText, cargaText, v); }}
              keyboardType="number-pad" placeholder="—" placeholderTextColor={c.inputPlaceholder}
            />
          </View>
          {/* Atalhos em minutos: ninguém pensa "180" para três minutos de descanso. */}
          <View style={styles.atalhosRow}>
            {ATALHOS_DESCANSO.map((segundos) => {
              const ativo = descansoText === String(segundos);
              return (
                <Pressable
                  key={segundos}
                  testID={`descanso-${segundos}-${item.treinoExercicioId}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: ativo }}
                  onPress={() => {
                    const v = String(segundos);
                    setDescansoText(v);
                    onChangeRecs(seriesText, execText, cargaText, v);
                  }}
                  style={({ pressed }) => [styles.atalho, ativo ? styles.atalhoAtivo : null, pressed ? { opacity: 0.7 } : null]}
                >
                  <Text style={[styles.atalhoText, ativo ? styles.atalhoTextAtivo : null]}>{formatDescanso(segundos)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* ── Footer: sair do grupo / vincular ── */}
      {(onSairDoGrupo || canVincular) ? (
        <View style={styles.footer}>
          {onSairDoGrupo ? (
            <Pressable onPress={onSairDoGrupo}
              style={({ pressed }) => [styles.sairBtn, pressed ? { opacity: 0.65 } : null]}>
              <Text style={styles.sairBtnText}>{t('treinos.card.sairDoGrupo')}</Text>
            </Pressable>
          ) : null}
          {canVincular ? (
            <Pressable onPress={() => { void onVincular(); }}
              style={({ pressed }) => [styles.vincularBtn, pressed ? { opacity: 0.65 } : null]}>
              <Text style={styles.vincularBtnText}>{t('treinos.card.vincularComProximo')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* ── Substitutos predefinidos ── */}
      <View style={styles.substitutosSection}>
        <View style={styles.substitutosHeader}>
          <Text style={styles.substitutosLabel}>
            {t('treinos.card.substitutos')}{alternativas.length > 0 ? ` (${alternativas.length})` : ''}
          </Text>
          <Pressable
            onPress={onOpenSubstitutoPicker}
            style={({ pressed }) => [styles.addSubstitutoBtn, pressed ? { opacity: 0.65 } : null]}
          >
            <Text style={styles.addSubstitutoBtnText}>+</Text>
          </Pressable>
        </View>
        {alternativas.length > 0 ? (
          <View style={styles.substitutosList}>
            {alternativas.map((alt) => (
              <View key={alt.id} style={styles.substitutoRow}>
                <View style={styles.substitutoInfo}>
                  <Text style={styles.substitutoName} numberOfLines={1}>{exerciseNameLabel(alt.name)}</Text>
                  <Text style={styles.substitutoMeta} numberOfLines={1}>{muscleGroupsLabel(alt.groupMuscles, locale)}</Text>
                </View>
                <Pressable
                  onPress={() => onRemoveAlternativa(alt.id)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.substitutoRemoveBtn, pressed ? { opacity: 0.5 } : null]}
                >
                  <Text style={styles.substitutoRemoveText}>✕</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      </>
      ) : null}

    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { borderRadius: 12, padding: 12, backgroundColor: c.cardAlt, gap: 10 },

    // Folga apertada de propósito: em tela de 384 dp com fonte do sistema maior,
    // "Agachamento" não cabia na coluna do nome e quebrava no meio da palavra.
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    thumbnailWrap: { width: 40, height: 40, flexShrink: 0 },
    thumbnail: { width: 40, height: 40, borderRadius: 8, backgroundColor: c.card },
    thumbnailOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center' },
    thumbnailPlayIcon: { color: '#fff', fontSize: 11, fontWeight: '800' },
    groupArrows: { flexDirection: 'column', gap: 2 },
    groupArrowBtn: { width: 28, height: 36, borderRadius: 5, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
    groupArrowText: { color: c.textSecondary, fontSize: 11, fontWeight: '700' },
    ordem: { color: c.accentInk, fontSize: 14, fontWeight: '800', minWidth: 14 },
    nameBlock: { flex: 1, minWidth: 0 },
    name: { color: c.textPrimary, fontSize: 14, fontWeight: '800' },
    meta: { color: c.textSecondary, fontSize: 11, marginTop: 1 },
    actions: { flexDirection: 'row', flexShrink: 0, gap: 4 },
    iconBtn: { width: 28, height: 28, borderRadius: 6, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
    iconBtnText: { color: c.textPrimary, fontSize: 13, fontWeight: '700' },
    removeBtn: { marginLeft: 12, width: 28, height: 28, borderRadius: 6, backgroundColor: c.errorBg, alignItems: 'center', justifyContent: 'center' },
    removeBtnText: { color: c.error, fontSize: 13, fontWeight: '800' },

    resumoRow: {
      flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44,
      paddingHorizontal: 10, borderRadius: 8, backgroundColor: c.card,
    },
    resumoText: { flex: 1, color: c.textPrimary, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
    resumoVazio: { color: c.textSecondary, fontWeight: '500' },
    resumoAcao: { color: c.accentInk, fontSize: 12, fontWeight: '700' },

    tecnicaRow: { flexDirection: 'row', gap: 5 },
    tecnicaChip: {
      flex: 1, paddingVertical: 5, paddingHorizontal: 4, borderRadius: 6,
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
      alignItems: 'center',
    },
    tecnicaChipNormal: { backgroundColor: c.accent, borderColor: c.accent },
    tecnicaText: { color: c.textSecondary, fontSize: 10, fontWeight: '600' },
    tecnicaTextActive: { color: '#fff', fontWeight: '800' },
    tecnicaTextNormal: { color: c.accentText, fontWeight: '800' },

    // Full grid (standalone)
    recsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    recCell: { width: '48%', gap: 3 },
    // Half row (in-group: reps + carga only)
    recsRow: { flexDirection: 'row', gap: 8 },
    recCellHalf: { flex: 1, gap: 3 },
    recLabel: { color: c.textSecondary, fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    recInput: {
      height: 36, borderRadius: 7,
      borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg,
      textAlign: 'center', color: c.inputText, fontSize: 14, fontWeight: '700',
    },

    atalhosRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    atalho: {
      paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, minHeight: 30, justifyContent: 'center',
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    atalhoAtivo: { backgroundColor: c.accent, borderColor: c.accent },
    atalhoText: { color: c.textSecondary, fontSize: 11, fontWeight: '700' },
    atalhoTextAtivo: { color: c.accentText },

    footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    sairBtn: {
      flex: 1, paddingVertical: 7, borderRadius: 6,
      borderWidth: 1, borderColor: c.error, backgroundColor: c.errorBg,
      alignItems: 'center',
    },
    sairBtnText: { color: c.error, fontSize: 12, fontWeight: '700' },
    vincularBtn: {
      flex: 1, paddingVertical: 7, borderRadius: 6,
      borderWidth: 1, borderColor: c.accent, backgroundColor: 'transparent',
      alignItems: 'center',
    },
    vincularBtnText: { color: c.accentInk, fontSize: 12, fontWeight: '700' },

    substitutosSection: { gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: c.cardBorder },
    substitutosHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    substitutosLabel: { color: c.textSecondary, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    addSubstitutoBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    addSubstitutoBtnText: { color: c.accentInk, fontSize: 16, fontWeight: '800' },
    substitutosList: { gap: 4 },
    substitutoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.card, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
    substitutoInfo: { flex: 1 },
    substitutoName: { color: c.textPrimary, fontSize: 12, fontWeight: '700' },
    substitutoMeta: { color: c.textSecondary, fontSize: 10, marginTop: 1 },
    substitutoRemoveBtn: { padding: 2 },
    substitutoRemoveText: { color: c.error, fontSize: 12, fontWeight: '800' },
    dimmed: { opacity: 0.2 },
  });
}
