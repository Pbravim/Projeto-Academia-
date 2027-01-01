import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chevron } from '../../shared/components/Chevron';
import { useLocale, useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { metadataLabel } from '../exerciseMetadataLabels';
import type { ExerciseCatalogControllerState } from '../hooks/useExerciseCatalogController';

import { ChipPicker, EXECUTION_TYPES, MediaFields, MOVEMENT_PATTERNS, MultiChipPicker, PRIMARY_EQUIPMENTS } from './ExerciseFormFields';

type Props = Pick<
  ExerciseCatalogControllerState,
  'draft' | 'editingExerciseId' | 'onChangeField' | 'onChangeMediaLocal' | 'midiaEmPreparo' | 'onIniciarPreparoDaMidia'
> & {
  musculosDoCatalogo: string[];
};

/** O que quase ninguém preenche ao criar um exercício: fica recolhido para o formulário caber na tela. */
export function MaisDetalhesDoExercicio({
  draft, editingExerciseId, onChangeField, onChangeMediaLocal, midiaEmPreparo, onIniciarPreparoDaMidia, musculosDoCatalogo,
}: Props) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [aberto, setAberto] = useState(false);

  return (
    <View style={styles.bloco}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={() => setAberto(!aberto)}
        style={({ pressed }) => [styles.cabecalho, pressed ? styles.pressionado : null]}>
        <View style={styles.textos}>
          <Text style={styles.titulo}>{t('exercises.form.maisDetalhes')}</Text>
          <Text style={styles.ajuda}>{t('exercises.form.maisDetalhesAjuda')}</Text>
        </View>
        <View style={aberto ? styles.setaAberta : styles.setaFechada}><Chevron cor={c.textSecondary} /></View>
      </Pressable>

      {aberto ? (
        <>
          <Text style={styles.ajuda}>{t('exercises.form.biomecanicoHelper')}</Text>
          <ChipPicker
            label={t('exercises.form.padraoMovimento')}
            options={MOVEMENT_PATTERNS}
            customPlaceholder={t('exercises.form.padraoMovimentoPlaceholder')}
            value={draft.movementPattern}
            onChange={(value) => onChangeField('movementPattern', value)}
            formatOption={(v) => metadataLabel('movementPattern', v, locale)}
          />
          <ChipPicker
            label={t('exercises.form.tipoExecucao')}
            options={EXECUTION_TYPES}
            allowCustom={false}
            value={draft.executionType}
            onChange={(value) => onChangeField('executionType', value)}
            formatOption={(v) => metadataLabel('executionType', v, locale)}
          />
          <ChipPicker
            label={t('exercises.form.equipamentoPrincipal')}
            options={PRIMARY_EQUIPMENTS}
            customPlaceholder={t('exercises.form.equipamentoPrincipalPlaceholder')}
            value={draft.primaryEquipment}
            onChange={(value) => onChangeField('primaryEquipment', value)}
            formatOption={(v) => metadataLabel('primaryEquipment', v, locale)}
          />
          <ChipPicker
            label={t('exercises.form.equipamentoSecundario')}
            options={PRIMARY_EQUIPMENTS}
            customPlaceholder={t('exercises.form.equipamentoSecundarioPlaceholder')}
            value={draft.secondaryEquipment}
            onChange={(value) => onChangeField('secondaryEquipment', value)}
            formatOption={(v) => metadataLabel('secondaryEquipment', v, locale)}
          />
          <MultiChipPicker
            label={t('exercises.form.musculosAlvo')}
            options={musculosDoCatalogo}
            placeholder={t('exercises.form.musculosAlvoPlaceholder')}
            customPlaceholder={t('exercises.form.musculoNomePlaceholder')}
            required={false}
            value={draft.musculoAlvo}
            onChange={(value) => onChangeField('musculoAlvo', value)}
          />
          <MediaFields
            exercicioId={editingExerciseId}
            mediaOnline={draft.mediaOnline}
            mediaLocal={draft.mediaLocal}
            onChangeOnline={(v) => onChangeField('mediaOnline', v)}
            onChangeLocal={onChangeMediaLocal}
            emPreparo={midiaEmPreparo}
            onIniciarPreparo={onIniciarPreparoDaMidia}
          />
          <Text style={styles.ajuda}>{t('exercises.form.cargaHelper')}</Text>
        </>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    bloco: { gap: 14, borderTopWidth: 1, borderTopColor: c.cardBorder },
    cabecalho: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingTop: 14, paddingRight: 4 },
    textos: { flex: 1, minWidth: 0, gap: 2 },
    titulo: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    ajuda: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    setaFechada: { transform: [{ rotate: '90deg' }] },
    setaAberta: { transform: [{ rotate: '-90deg' }] },
    pressionado: { opacity: c.pressedOpacity },
  });
}
