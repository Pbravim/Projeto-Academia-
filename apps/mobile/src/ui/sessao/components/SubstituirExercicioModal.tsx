import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { CandidatoSubstituto } from '../../../application/sessoes/use-cases/SugerirSubstitutosUseCase';
import { matchesExerciseQuery, primeiroOsExatos } from '../../../domain/exercises/matchesExerciseQuery';
import type { SubstituicaoMotivo } from '../../../domain/sessoes/entities/SessaoExercicio';
import { metadataLabel } from '../../exercises/exerciseMetadataLabels';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupsLabel } from '../../exercises/muscleGroupLabel';
import { AreaComTecladoSoAndroid } from '../../shared/components/AreaComTecladoSoAndroid';
import { FaixaDaBarraDoSistema } from '../../shared/components/FaixaDaBarraDoSistema';
import { resolveFullMediaSource, resolveThumbSource, resolveThumbSourceOrPlaceholder } from '../../shared/exerciseMedia';
import { useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { useLocale } from '../../shared/i18n/localeContext';
import { useTheme } from '../../shared/theme';

const LIMITE_CATALOGO = 30;

interface Props {
  visible: boolean;
  candidatos: CandidatoSubstituto[];
  onConfirmar: (novoExercicioId: string, motivo: SubstituicaoMotivo | null) => void;
  onFechar: () => void;
}

export function SubstituirExercicioModal({ visible, candidatos, onConfirmar, onFechar }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const temBusca = query.trim().length > 0;

  const naoCatalogo = useMemo(() => candidatos.filter((item) => item.similaridade !== 'catalogo'), [candidatos]);

  const { predefinidos, quaseIguais, similares, mesmoGrupo, catalogo } = useMemo(() => {
    const candidatoCasa = (item: CandidatoSubstituto) =>
      matchesExerciseQuery(query, {
        name: item.exercicio.name,
        nameVariations: item.exercicio.nameVariations,
        groupMuscles: item.exercicio.groupMuscles,
        equipment: item.exercicio.equipment,
        primaryEquipment: item.exercicio.primaryEquipment,
        secondaryEquipment: item.exercicio.secondaryEquipment,
      });

    const candidatosFiltrados = temBusca
      ? primeiroOsExatos(query, naoCatalogo.filter(candidatoCasa), (item) => item.exercicio) : naoCatalogo;

    return {
      predefinidos: candidatosFiltrados.filter((item) => item.predefinido),
      quaseIguais: candidatosFiltrados.filter((item) => !item.predefinido && item.similaridade === 'quase_igual'),
      similares: candidatosFiltrados.filter((item) => !item.predefinido && item.similaridade === 'similar'),
      mesmoGrupo: candidatosFiltrados.filter((item) => !item.predefinido && item.similaridade === 'mesmo_grupo'),
      catalogo: temBusca
        ? primeiroOsExatos(query, candidatos.filter((item) => item.similaridade === 'catalogo' && candidatoCasa(item)), (item) => item.exercicio)
          .slice(0, LIMITE_CATALOGO)
        : [],
    };
  }, [candidatos, naoCatalogo, query, temBusca]);

  const totalVisivel = predefinidos.length + quaseIguais.length + similares.length + mesmoGrupo.length + catalogo.length;

  const handleSelecionado = (id: string) => setSelecionado((prev) => (prev === id ? null : id));

  const confirmar = (motivo: SubstituicaoMotivo | null) => {
    if (!selecionado) return;
    onConfirmar(selecionado, motivo);
    setSelecionado(null);
    setQuery('');
  };

  const fechar = () => {
    setSelecionado(null);
    setQuery('');
    onFechar();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={fechar}>
      <AreaComTecladoSoAndroid style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('sessao.substituir.title')}</Text>
            <Pressable onPress={fechar} style={({ pressed }) => [styles.closeBtn, pressed ? { opacity: 0.6 } : null]}>
              <Text style={styles.closeBtnText}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.buscaWrap}>
            <TextInput
              style={styles.buscaInput}
              placeholder={t('sessao.substituir.buscar')}
              placeholderTextColor={c.inputPlaceholder}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
            {predefinidos.length > 0 ? (
              <>
                <Text style={[styles.sectionLabel, styles.sectionLabelPredefinido]}>{t('sessao.substituir.predefinidos')}</Text>
                {predefinidos.map((cand) => (
                  <CandidatoRow
                    key={cand.exercicio.id}
                    candidato={cand}
                    selected={selecionado === cand.exercicio.id}
                    onPress={() => handleSelecionado(cand.exercicio.id)}
                    styles={styles}
                    theme={c}
                  />
                ))}
              </>
            ) : null}

            {quaseIguais.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>{t('sessao.substituir.quaseIgual')}</Text>
                {quaseIguais.map((cand) => (
                  <CandidatoRow
                    key={cand.exercicio.id}
                    candidato={cand}
                    selected={selecionado === cand.exercicio.id}
                    onPress={() => handleSelecionado(cand.exercicio.id)}
                    styles={styles}
                    theme={c}
                  />
                ))}
              </>
            ) : null}

            {similares.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>{t('sessao.substituir.similar')}</Text>
                {similares.map((cand) => (
                  <CandidatoRow
                    key={cand.exercicio.id}
                    candidato={cand}
                    selected={selecionado === cand.exercicio.id}
                    onPress={() => handleSelecionado(cand.exercicio.id)}
                    styles={styles}
                    theme={c}
                  />
                ))}
              </>
            ) : null}

            {mesmoGrupo.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>{t('sessao.substituir.mesmoGrupo')}</Text>
                {mesmoGrupo.map((cand) => (
                  <CandidatoRow
                    key={cand.exercicio.id}
                    candidato={cand}
                    selected={selecionado === cand.exercicio.id}
                    onPress={() => handleSelecionado(cand.exercicio.id)}
                    styles={styles}
                    theme={c}
                  />
                ))}
              </>
            ) : null}

            {catalogo.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>{t('sessao.substituir.catalogo')}</Text>
                {catalogo.map((cand) => (
                  <CandidatoRow
                    key={cand.exercicio.id}
                    candidato={cand}
                    selected={selecionado === cand.exercicio.id}
                    onPress={() => handleSelecionado(cand.exercicio.id)}
                    styles={styles}
                    theme={c}
                  />
                ))}
              </>
            ) : null}

            {!temBusca && naoCatalogo.length === 0 ? (
              <Text style={styles.emptyText}>{t('sessao.substituir.vazio')}</Text>
            ) : null}

            {temBusca && totalVisivel === 0 ? (
              <Text style={styles.emptyText}>{t('sessao.substituir.semResultado')}</Text>
            ) : null}
          </ScrollView>

          {selecionado ? (
            <View style={styles.motivoSection}>
              <Text style={styles.motivoLabel}>{t('sessao.substituir.motivoLabel')}</Text>
              <View style={styles.motivoRow}>
                <Pressable
                  onPress={() => confirmar('equipamento_indisponivel')}
                  style={({ pressed }) => [styles.motivoBtn, pressed ? { opacity: 0.8 } : null]}
                >
                  <Text style={styles.motivoBtnText}>{t('sessao.substituir.motivoEquipamento')}</Text>
                </Pressable>
                <Pressable
                  onPress={() => confirmar('variacao')}
                  style={({ pressed }) => [styles.motivoBtn, pressed ? { opacity: 0.8 } : null]}
                >
                  <Text style={styles.motivoBtnText}>{t('sessao.substituir.motivoVariar')}</Text>
                </Pressable>
              </View>
              <Pressable
                onPress={() => confirmar(null)}
                style={({ pressed }) => [styles.confirmarBtn, pressed ? { opacity: 0.85 } : null]}
              >
                <Text style={styles.confirmarBtnText}>{t('sessao.substituir.confirmar')}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </AreaComTecladoSoAndroid>
      <FaixaDaBarraDoSistema />
    </Modal>
  );
}

function CandidatoRow({
  candidato,
  selected,
  onPress,
  styles,
  theme,
}: {
  candidato: CandidatoSubstituto;
  selected: boolean;
  onPress: () => void;
  styles: ReturnType<typeof makeStyles>;
  theme: ReturnType<typeof useTheme>;
}) {
  const locale = useLocale();
  const t = useT();
  const ex = candidato.exercicio;
  const [playing, setPlaying] = useState(false);
  const thumbSource = resolveThumbSource(ex.mediaLocal, ex.id);
  const gifSource = playing ? (resolveFullMediaSource(ex.mediaLocal) ?? thumbSource) : thumbSource;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.candidatoRow, selected ? styles.candidatoRowSelected : null, pressed ? { opacity: 0.8 } : null]}
    >
      {gifSource ? (
        <Pressable onPress={() => setPlaying((v) => !v)} hitSlop={4} style={styles.candidatoThumbnailWrap}>
          <Image source={gifSource} style={styles.candidatoThumbnail} contentFit="cover" autoplay={playing} />
          {!playing ? (
            <View style={styles.thumbnailOverlay}>
              <Text style={styles.thumbnailPlayIcon}>▶</Text>
            </View>
          ) : null}
        </Pressable>
      ) : (
        <View style={styles.candidatoThumbnailWrap}>
          <Image source={resolveThumbSourceOrPlaceholder(ex.mediaLocal, ex.id)} style={styles.candidatoThumbnail} contentFit="cover" autoplay={false} />
        </View>
      )}
      <View style={styles.candidatoInfo}>
        <Text style={[styles.candidatoNome, selected ? styles.candidatoNomeSelected : null]} numberOfLines={1}>
          {exerciseNameLabel(ex.name)}
        </Text>
        <Text style={styles.candidatoMeta}>
          {muscleGroupsLabel(ex.groupMuscles, locale)}{ex.equipment ? ` · ${metadataLabel('equipment', ex.equipment, locale)}` : ''}
        </Text>
        {candidato.ultimaExecucao ? (
          <Text style={styles.candidatoUltimo}>
            {t('sessao.substituir.ultimo', { carga: formatNumber(candidato.ultimaExecucao.cargaKg, locale), reps: candidato.ultimaExecucao.repeticoes })}
          </Text>
        ) : null}
      </View>
      {selected ? <Text style={styles.checkmark}>✓</Text> : null}
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: c.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 32 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, borderBottomWidth: 1, borderBottomColor: c.cardBorder },
    title: { color: c.textPrimary, fontSize: 17, fontWeight: '800' },
    closeBtn: { padding: 6 },
    closeBtnText: { color: c.textSecondary, fontSize: 18 },
    buscaWrap: { paddingHorizontal: 16, paddingTop: 12 },
    buscaInput: {
      backgroundColor: c.cardAlt,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.cardBorder,
      paddingHorizontal: 14,
      paddingVertical: 10,
      color: c.textPrimary,
      fontSize: 14,
    },
    list: { padding: 16, gap: 8 },
    sectionLabel: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 8, marginBottom: 4 },
    sectionLabelPredefinido: { color: c.accentInk },
    candidatoRow: { backgroundColor: c.card, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: c.cardBorder },
    candidatoRowSelected: { borderColor: c.accent, backgroundColor: c.accentLight },
    candidatoThumbnailWrap: { width: 44, height: 44, flexShrink: 0 },
    candidatoThumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.cardAlt },
    thumbnailOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center' },
    thumbnailPlayIcon: { color: '#fff', fontSize: 11, fontWeight: '800' },
    candidatoInfo: { flex: 1, gap: 3 },
    candidatoNome: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    candidatoNomeSelected: { color: c.accentInk },
    candidatoMeta: { color: c.textSecondary, fontSize: 12 },
    candidatoUltimo: { color: c.accentInk, fontSize: 12, fontWeight: '600' },
    checkmark: { color: c.accentInk, fontSize: 18, fontWeight: '800', marginLeft: 8 },
    emptyText: { color: c.textSecondary, fontSize: 14, textAlign: 'center', paddingVertical: 24 },
    motivoSection: { borderTopWidth: 1, borderTopColor: c.cardBorder, padding: 16, gap: 10 },
    motivoLabel: { color: c.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
    motivoRow: { flexDirection: 'row', gap: 8 },
    motivoBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder },
    motivoBtnText: { color: c.textPrimary, fontSize: 13, fontWeight: '600' },
    confirmarBtn: { backgroundColor: c.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
    confirmarBtnText: { color: c.accentText, fontSize: 15, fontWeight: '800' },
  });
}
