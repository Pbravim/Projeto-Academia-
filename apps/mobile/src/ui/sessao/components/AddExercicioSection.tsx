import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { gruposComExatosPrimeiro, matchesExerciseQuery } from '../../../domain/exercises/matchesExerciseQuery';
import { metadataLabel } from '../../exercises/exerciseMetadataLabels';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupLabel, muscleGroupsLabel } from '../../exercises/muscleGroupLabel';
import { ListaEmPartes } from '../../shared/components/ListaEmPartes';
import { resolveFullMediaSource, resolveThumbSource, resolveThumbSourceOrPlaceholder } from '../../shared/exerciseMedia';
import { useT } from '../../shared/i18n';
import { useLocale } from '../../shared/i18n/localeContext';
import { useTheme } from '../../shared/theme';
import { groupExercisesByMuscle } from '../../treinos/presenters/groupExercisesByMuscle';
import { useEnvioUnico } from '../hooks/useEnvioUnico';

interface Props {
  availableExercises: ExercisePrimitives[];
  /** Catálogo ainda sendo lido: lista vazia aqui não significa "tudo já está na sessão". */
  carregando?: boolean;
  onAdd: (id: string) => Promise<void>;
}

export function AddExercicioSection({ availableExercises, carregando = false, onAdd }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  // Agrupar e ordenar 500+ exercícios a cada render travava a sessão; só refaz quando a lista muda.
  const [busca, setBusca] = useState('');
  const envio = useEnvioUnico();
  const [adicionandoId, setAdicionandoId] = useState<string | null>(null);
  const adicionar = (id: string) => envio.enviar(async () => { setAdicionandoId(id); await onAdd(id); });
  // #169: a busca só filtra a partir de 2 letras — com 1 letra abriria quase o catálogo inteiro.
  const buscaAtiva = busca.trim().length >= 2;
  const grupos = useMemo(
    () => gruposComExatosPrimeiro(buscaAtiva ? busca : '', groupExercisesByMuscle(
      buscaAtiva ? availableExercises.filter((ex) => matchesExerciseQuery(busca, ex)) : availableExercises,
      { todosOsGrupos: !buscaAtiva },
    ), 'items', (ex) => ex),
    [availableExercises, busca, buscaAtiva],
  );

  if (carregando) {
    return <Text style={styles.emptyAddText}>{t('sessao.addExercicio.carregando')}</Text>;
  }

  if (availableExercises.length === 0) {
    return <Text style={styles.emptyAddText}>{t('sessao.addExercicio.empty')}</Text>;
  }

  return (
    <View style={styles.addExercicioList}>
      <TextInput
        style={styles.searchInput}
        placeholder={t('exercises.catalog.searchPlaceholder')}
        placeholderTextColor={c.inputPlaceholder}
        value={busca}
        onChangeText={setBusca}
        clearButtonMode="while-editing"
      />
      {buscaAtiva && grupos.length === 0 ? (
        <Text style={styles.emptyAddText}>{t('exercises.catalog.noneFound')}</Text>
      ) : null}
      {grupos.map(({ group, items }) => (
        <ExerciseGroup key={group} group={group} items={items} onAdd={adicionar} adicionandoId={envio.enviando ? adicionandoId : null} aberto={buscaAtiva} />
      ))}
    </View>
  );
}

interface ExerciseGroupProps {
  group: string;
  items: ExercisePrimitives[];
  onAdd: (id: string) => Promise<void>;
  /** Exercício sendo adicionado: a lista espera por ele. */
  adicionandoId: string | null;
  /** Busca ativa: o grupo aparece aberto para mostrar os resultados. */
  aberto: boolean;
}

function ExerciseGroup({ group, items, onAdd, adicionandoId, aberto }: ExerciseGroupProps) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [expandido, setExpanded] = useState(false);
  const expanded = aberto || expandido;
  const [playingId, setPlayingId] = useState<string | null>(null);

  return (
    <View>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        style={({ pressed }) => [styles.groupHeader, pressed ? { opacity: 0.85 } : null]}
      >
        <View style={styles.groupHeaderLeft}>
          <Text style={styles.groupTitle}>{muscleGroupLabel(group, locale)}</Text>
          <View style={styles.groupBadge}>
            <Text style={styles.groupBadgeText}>{items.length}</Text>
          </View>
        </View>
        <Text style={styles.groupChevron}>{expanded ? '▲' : '▼'}</Text>
      </Pressable>

      {expanded ? (
        <View style={styles.groupBody}>
          <ListaEmPartes itens={items}>{(ex) => {
            const playing = playingId === ex.id;
            const thumbSource = resolveThumbSource(ex.mediaLocal, ex.id);
            const gifSource = playing ? (resolveFullMediaSource(ex.mediaLocal) ?? thumbSource) : thumbSource;
            return (
              <Pressable
                key={ex.id}
                onPress={() => { void onAdd(ex.id); }}
                disabled={adicionandoId !== null}
                accessibilityState={{ busy: adicionandoId === ex.id, disabled: adicionandoId !== null }}
                style={({ pressed }) => [styles.exerciseCard, pressed ? { opacity: 0.7 } : null, adicionandoId !== null && adicionandoId !== ex.id ? { opacity: 0.4 } : null]}
              >
                {gifSource ? (
                  <Pressable onPress={() => setPlayingId((prev) => (prev === ex.id ? null : ex.id))} hitSlop={4} style={styles.thumbnailWrap}>
                    <Image source={gifSource} style={styles.thumbnail} contentFit="cover" autoplay={playing} />
                    {!playing ? (
                      <View style={styles.thumbnailOverlay}>
                        <Text style={styles.thumbnailPlayIcon}>▶</Text>
                      </View>
                    ) : null}
                  </Pressable>
                ) : (
                  <View style={styles.thumbnailWrap}>
                    <Image source={resolveThumbSourceOrPlaceholder(ex.mediaLocal, ex.id)} style={styles.thumbnail} contentFit="cover" autoplay={false} />
                  </View>
                )}
                <View style={styles.exerciseInfo}>
                  <Text style={styles.exerciseName}>{exerciseNameLabel(ex.name)}</Text>
                  <Text style={styles.exerciseMeta}>{adicionandoId === ex.id ? t('sessao.addExercicio.adicionando') : ex.category ? `${muscleGroupsLabel(ex.groupMuscles, locale)} · ${metadataLabel('category', ex.category, locale)}` : muscleGroupsLabel(ex.groupMuscles, locale)}</Text>
                </View>
              </Pressable>
            );
          }}</ListaEmPartes>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    addExercicioList: { gap: 4 },
    searchInput: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card, color: c.inputText, paddingHorizontal: 12, fontSize: 14, marginBottom: 4 },
    emptyAddText: { color: c.textSecondary, fontSize: 13 },
    groupHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.hero, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 2 },
    groupHeaderLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
    groupTitle: { color: c.heroText, fontSize: 13, fontWeight: '800' },
    groupBadge: { backgroundColor: c.accent, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
    groupBadgeText: { color: c.accentText, fontSize: 11, fontWeight: '800' },
    groupChevron: { color: c.heroSubtext, fontSize: 10, fontWeight: '700' },
    groupBody: { gap: 4, paddingBottom: 4 },
    exerciseCard: { borderRadius: 12, padding: 12, backgroundColor: c.cardAlt, flexDirection: 'row', alignItems: 'center', gap: 10 },
    thumbnailWrap: { width: 44, height: 44, flexShrink: 0 },
    thumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.card },
    thumbnailOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center' },
    thumbnailPlayIcon: { color: '#fff', fontSize: 11, fontWeight: '800' },
    exerciseInfo: { flex: 1 },
    exerciseName: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    exerciseMeta: { color: c.textSecondary, fontSize: 12, marginTop: 2 },
  });
}
