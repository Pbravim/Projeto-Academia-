import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { UltimaExecucaoValida } from '../../../domain/historico/repositories/HistoricoRepository';
import { Chevron } from '../../shared/components/Chevron';
import { DangerButton } from '../../shared/components/DangerButton';
import { PrimaryButton } from '../../shared/components/PrimaryButton';
import { SecondaryButton } from '../../shared/components/SecondaryButton';
import { useLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';
import { MidiaDoExercicio } from '../components/ExerciseMediaViewer';
import { metadataLabel } from '../exerciseMetadataLabels';
import { exerciseNameLabel } from '../exerciseNameLabel';
import { muscleGroupsLabel } from '../muscleGroupLabel';

interface Props {
  exercicio: ExercisePrimitives;
  ultima: UltimaExecucaoValida | undefined;
  excluindo: boolean;
  erro: string | null;
  onVoltar: () => void;
  onHistorico: () => void;
  onEditar: () => void;
  onExcluir: () => void;
}

/** O catálogo guarda os músculos como "flexores_antebraco". */
const musculos = (valores: string[]) => valores.map((valor) => exerciseNameLabel(valor.replaceAll('_', ' '))).join(', ');

/** Página de um exercício: o movimento, a ficha dele e o que dá para fazer. Campo sem valor não aparece. */
export function ExerciseDetailScreen({ exercicio, ultima, excluindo, erro, onVoltar, onHistorico, onEditar, onExcluir }: Props) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  useFecharComVoltar(true, onVoltar);

  const grupos = muscleGroupsLabel(exercicio.groupMuscles, locale);
  const campo = (nome: Parameters<typeof metadataLabel>[0], valor: string | null) => (valor ? metadataLabel(nome, valor, locale) : '');
  const ficha = [
    [t('exercises.detail.ultimaCarga'), ultima ? t('exercises.detail.cargaEReps', { carga: formatNumber(ultima.cargaKg, locale), reps: ultima.repeticoes }) : ''],
    [t('exercises.form.equipamento'), campo('equipment', exercicio.equipment)],
    [t('exercises.form.equipamentoPrincipal'), campo('primaryEquipment', exercicio.primaryEquipment)],
    [t('exercises.form.equipamentoSecundario'), campo('secondaryEquipment', exercicio.secondaryEquipment)],
    [t('exercises.form.musculosAlvo'), musculos(exercicio.musculoAlvo)],
    [t('exercises.detail.estabilizadores'), musculos(exercicio.stabilizers)],
    [t('exercises.form.padraoMovimento'), campo('movementPattern', exercicio.movementPattern)],
    [t('exercises.form.tipoExecucao'), campo('executionType', exercicio.executionType)],
    [t('exercises.detail.outrosNomes'), exercicio.nameVariations.map(exerciseNameLabel).join(', ')],
  ].filter(([, valor]) => valor);

  return (
    <ScrollView style={styles.tela} contentContainerStyle={styles.conteudo}>
      <View>
        <Pressable accessibilityRole="button" onPress={onVoltar} style={({ pressed }) => [styles.voltar, pressed ? styles.pressionado : null]}>
          <Chevron cor={c.accentInk} direcao="esquerda" />
          <Text style={styles.voltarTexto}>{t('common.back')}</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.titulo}>{exerciseNameLabel(exercicio.name)}</Text>
        <Text style={styles.subtitulo}>{[grupos, campo('category', exercicio.category)].filter(Boolean).join(' · ')}</Text>
      </View>

      <View style={styles.midia}>
        <MidiaDoExercicio mediaOnline={exercicio.mediaOnline} mediaLocal={exercicio.mediaLocal} />
      </View>

      {ficha.length > 0 ? (
        <View style={styles.ficha}>
          {ficha.map(([rotulo, valor], indice) => (
            <View key={rotulo} style={[styles.linha, indice > 0 ? styles.separada : null]}>
              <Text style={styles.rotulo}>{rotulo}</Text>
              <Text style={styles.valor}>{valor}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.acoes}>
        <PrimaryButton label={t('exercises.detail.verHistorico')} onPress={onHistorico} />
        <SecondaryButton label={t('exercises.detail.editar')} onPress={onEditar} />
      </View>
      <View style={styles.destrutivo}>
        {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{erro}</Text> : null}
        <DangerButton label={excluindo ? t('exercises.card.excluindo') : t('exercises.detail.excluir')} disabled={excluindo} onPress={onExcluir} />
      </View>
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 20 },
    voltar: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, minHeight: 48, paddingLeft: 4, paddingRight: 16 },
    voltarTexto: { color: c.accentInk, fontSize: 15, fontWeight: '700' },
    titulo: { color: c.textPrimary, fontSize: 26, fontWeight: '800' },
    subtitulo: { marginTop: 4, color: c.textSecondary, fontSize: 15 },
    midia: { borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    ficha: { paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    linha: { gap: 2, paddingVertical: 12 },
    separada: { borderTopWidth: 1, borderTopColor: c.cardBorder },
    rotulo: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    valor: { color: c.textPrimary, fontSize: 16, lineHeight: 22 },
    acoes: { gap: 12 },
    destrutivo: { gap: 12, paddingTop: 20, borderTopWidth: 1, borderTopColor: c.cardBorder },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
    pressionado: { opacity: c.pressedOpacity },
  });
}
