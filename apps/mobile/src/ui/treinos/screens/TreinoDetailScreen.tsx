import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { gruposComExatosPrimeiro, matchesExerciseQuery } from '../../../domain/exercises/matchesExerciseQuery';
import { parseDecimalInput } from '../../../shared/utils/parseDecimalInput';
import { ExerciseMediaViewer } from '../../exercises/components/ExerciseMediaViewer';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useAndroidBack } from '../../shared/hooks/useAndroidBack';
import { useLocale, useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { AvisoNaoSalvo } from '../codigo/avisos';
import { AvisoExercicioRemovido } from '../components/AvisoExercicioRemovido';
import { ExercicioCardTreino } from '../components/ExercicioCardTreino';
import { ExercisePickerGroup } from '../components/ExercisePickerGroup';
import { SubstitutosPickerModal } from '../components/SubstitutosPickerModal';
import { TreinoDetailHeader } from '../components/TreinoDetailHeader';
import { TreinoDetailRodape } from '../components/TreinoDetailRodape';
import type { TreinoDetailControllerState } from '../hooks/useTreinoDetailController';
import { buildTreinoDetailViewModel } from '../presenters/buildTreinoDetailViewModel';
import { faixaComoTexto, type FaixaTexto, interpretarFaixa } from '../presenters/faixaReps';
import { groupExercisesByMuscle } from '../presenters/groupExercisesByMuscle';

interface Recs { series: string; execucoes: string; carga: string; descanso: string }
type TreinoExercicio = TreinoDetailControllerState['treinoExercicios'][number];
type Recomendacoes = Pick<TreinoExercicio,
  'seriesRecomendadas' | 'execucoesRecomendadas' | 'cargaPadrao' | 'tempoDescansoSegundos'>;

const comoTexto = (valor: number | null) => (valor != null ? String(valor) : '');

function recsIniciais(te: Recomendacoes): Recs {
  return {
    series: comoTexto(te.seriesRecomendadas),
    execucoes: comoTexto(te.execucoesRecomendadas),
    carga: comoTexto(te.cargaPadrao),
    descanso: comoTexto(te.tempoDescansoSegundos),
  };
}

function recsIguais(a: Recs, b: Recs): boolean {
  return a.series === b.series && a.execucoes === b.execucoes && a.carga === b.carga && a.descanso === b.descanso;
}

function grupoLabel(n: number, t: (key: string) => string): string {
  if (n === 2) return t('treinos.detail.grupoLabel.biSet');
  if (n === 3) return t('treinos.detail.grupoLabel.triSet');
  return t('treinos.detail.grupoLabel.circuito');
}

function grupoColor(n: number): string {
  if (n === 2) return '#16a34a';
  if (n === 3) return '#ea580c';
  return '#0891b2';
}

function gerarGrupoId(): string {
  return `g_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function TreinoDetailScreen({
  treino,
  treinoExercicios,
  availableExercises,
  exercisesById,
  errorMessage,
  feedbackMessage,
  isLoading = false,
  isReordering,
  onAddExercicio,
  onAddMultiplosExercicios,
  onRemoveExercicio,
  remocaoPendente,
  onDesfazerRemocao,
  onMoveUp,
  onMoveDown,
  onMoveUpInGroup,
  onMoveDownInGroup,
  onUpdateRecomendacoes,
  onUpdateFaixa,
  onUpdateMetodoGrupo,
  onUpdateNome,
  onUpdateObjetivo,
  alternativasByExercicioId,
  onAddAlternativa,
  onRemoveAlternativa,
  getSessaoAtiva,
  cancelarSessao,
  isExporting,
  onExportar,
  onBack,
  onGoToSessao,
  acaoDeCompartilhar,
  registrarPendencias,
  onComecar,
}: TreinoDetailControllerState & {
  acaoDeCompartilhar?: ReactNode;
  /** Quem monta a tela pergunta, por aqui, se há recomendações digitadas e não salvas. */
  registrarPendencias?: (tem: (() => boolean) | null) => void;
  /** Inicia a sessão deste treino. */
  onComecar?: () => Promise<void>;
}) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  useAndroidBack(() => { handleVoltar(); });

  const viewModel = useMemo(
    () => buildTreinoDetailViewModel(treino, treinoExercicios, exercisesById, locale),
    [treino, treinoExercicios, exercisesById, locale]
  );

  const notAddedExercises = useMemo(() => {
    const addedExercicioIds = new Set(treinoExercicios.map((te) => te.exercicioId));
    return availableExercises.filter((e) => !addedExercicioIds.has(e.id));
  }, [availableExercises, treinoExercicios]);

  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [substitutoPickerFor, setSubstitutoPickerFor] = useState<{ exercicioId: string } | null>(null);
  const [mediaViewerInfo, setMediaViewerInfo] = useState<{ name: string; mediaLocal: string | null; mediaOnline: string | null } | null>(null);

  const recsRef = useRef<Map<string, Recs>>(new Map());
  // Faixa de repetições e esforço alvo: só o que o aluno mexeu entra aqui.
  const faixaRef = useRef<Map<string, FaixaTexto>>(new Map());
  useEffect(() => {
    for (const te of treinoExercicios) {
      if (!recsRef.current.has(te.id)) recsRef.current.set(te.id, recsIniciais(te));
    }
  }, [treinoExercicios]);
  // #121: só há o que salvar se alguma recomendação mudou desde a abertura.
  const foiAlterado = (te: TreinoExercicio) => {
    const atual = recsRef.current.get(te.id);
    if (atual !== undefined && !recsIguais(atual, recsIniciais(te))) return true;
    const faixa = faixaRef.current.get(te.id);
    const inicial = faixaComoTexto(te);
    return faixa !== undefined && (faixa.max !== inicial.max || faixa.rir !== inicial.rir);
  };
  const temAlteracoes = () => treinoExercicios.some(foiAlterado);

  useEffect(() => {
    registrarPendencias?.(temAlteracoes);
    return () => registrarPendencias?.(null);
  });

  const [isSaving, setIsSaving] = useState(false);
  // O arquivo sai do que está salvo: com algo digitado, a pessoa escolhe antes.
  const [avisarExportacao, setAvisarExportacao] = useState(false);
  const exportar = () => {
    if (temAlteracoes()) setAvisarExportacao(true);
    else void onExportar();
  };

  const [naoSalvou, setNaoSalvou] = useState(false);
  const removendo = useRef(new Set<string>());
  const [avisarSaida, setAvisarSaida] = useState(false);

  const salvarExercicio = async (te: TreinoExercicio): Promise<boolean> => {
    const vals = recsRef.current.get(te.id);
    if (!vals) return true;
    const s = parseInt(vals.series, 10);
    const e = parseInt(vals.execucoes, 10);
    const cv = parseDecimalInput(vals.carga);
    const d = parseInt(vals.descanso, 10);
    const salvou = await onUpdateRecomendacoes(
      te.id,
      Number.isInteger(s) && s > 0 ? s : null,
      Number.isInteger(e) && e > 0 ? e : null,
      // Carga 0 é válida (peso corporal) — SerieRegistrada aceita >= 0; descartar
      // silenciosamente quebrava a sugestão de progressão de barra fixa etc.
      Number.isFinite(cv) && cv >= 0 ? cv : null,
      Number.isInteger(d) && d > 0 ? d : null,
    );
    if (salvou === false) return false;
    // O teto depende do piso recém-salvo: mexer só nas repetições também revalida a faixa.
    if (!onUpdateFaixa) return true;
    const faixa = interpretarFaixa(vals.execucoes, faixaRef.current.get(te.id) ?? faixaComoTexto(te));
    if (faixa.execucoesMaximas === (te.execucoesMaximas ?? null) && faixa.rirAlvo === (te.rirAlvo ?? null)) return true;
    return await onUpdateFaixa(te.id, faixa.execucoesMaximas, faixa.rirAlvo) !== false;
  };

  /** O "Desfazer" devolve o que está salvo: o que foi digitado é salvo antes; se não der, o exercício fica no treino. */
  const remover = async (te: TreinoExercicio) => {
    // O cartão só sai no fim: um segundo toque no ✕ tentaria remover o que já saiu.
    if (removendo.current.has(te.id)) return;
    removendo.current.add(te.id);
    try {
      if (foiAlterado(te) && !(await salvarExercicio(te))) { setNaoSalvou(true); return; }
      await onRemoveExercicio(te.id);
      // Só continua avisando se sobrou outro exercício com algo por salvar.
      if (!treinoExercicios.some((outro) => outro.id !== te.id && foiAlterado(outro))) setNaoSalvou(false);
    } finally {
      removendo.current.delete(te.id);
    }
  };

  /** Devolve se tudo foi salvo; se não, o rodapé avisa e o que foi digitado continua na tela. */
  const salvarRecomendacoes = async (): Promise<boolean> => {
    setIsSaving(true);
    setNaoSalvou(false);
    let tudoSalvo = true;
    for (const te of treinoExercicios) {
      if (!(await salvarExercicio(te))) tudoSalvo = false;
    }
    setIsSaving(false);
    setNaoSalvou(!tudoSalvo);
    return tudoSalvo;
  };
  const performSave = async (aoVoltar: boolean) => {
    const mudou = temAlteracoes();
    if (await salvarRecomendacoes() || (aoVoltar && !mudou)) onBack();
    else if (aoVoltar) setAvisarSaida(true); // Quem quer sair não fica preso a um salvamento que falha.
  };
  const comecar = async () => {
    if (temAlteracoes() && !(await salvarRecomendacoes())) return;
    await onComecar?.();
    onBack();
  };

  const [sessaoConflito, setSessaoConflito] = useState<{ id: string; nome: string; aoVoltar: boolean } | null>(null);

  const handleSaveAll = async (aoVoltar = false) => {
    if (isSaving) return;
    if (treinoExercicios.length === 0) { onBack(); return; }

    const sessaoAtiva = await getSessaoAtiva();
    if (sessaoAtiva) {
      // #121: voltar sem alterações não mexe na sessão; com alterações, dá para descartá-las.
      if (aoVoltar && !temAlteracoes()) { onBack(); return; }
      setSessaoConflito({ id: sessaoAtiva.id, nome: sessaoAtiva.treinoNomeSnapshot, aoVoltar });
      return;
    }

    await performSave(aoVoltar);
  };
  const handleVoltar = () => { void handleSaveAll(true); };

  const filteredExercises = useMemo(
    () => notAddedExercises.filter((e) => matchesExerciseQuery(search, e)),
    [notAddedExercises, search]
  );

  const groupedExercises = useMemo(
    () => gruposComExatosPrimeiro(
      search, groupExercisesByMuscle(filteredExercises, { todosOsGrupos: search.trim() === '' }), 'items', (ex) => ex,
    ),
    [filteredExercises, search],
  );

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddSelected = async () => {
    if (selected.size === 0) return;
    await onAddMultiplosExercicios(Array.from(selected));
    setSelected(new Set());
    setSearch('');
  };

  // Sorted exercises for group rendering
  const sorted = [...treinoExercicios].sort((a, b) => a.ordem - b.ordem);

  // Agrupa exercícios adjacentes com o mesmo grupoId
  interface Bloco {
    tipo: 'single' | 'grupo';
    grupoId: string | null;
    exercicios: typeof sorted;
  }

  const blocos: Bloco[] = [];
  for (const te of sorted) {
    if (te.grupoId) {
      const ultimo = blocos[blocos.length - 1];
      if (ultimo?.tipo === 'grupo' && ultimo.grupoId === te.grupoId) {
        ultimo.exercicios.push(te);
      } else {
        blocos.push({ tipo: 'grupo', grupoId: te.grupoId, exercicios: [te] });
      }
    } else {
      blocos.push({ tipo: 'single', grupoId: null, exercicios: [te] });
    }
  }

  // Vincula dois exercícios (ou adiciona ao grupo existente)
  const vincular = async (teId: string, nextId: string, grupoId: string | null) => {
    const gid = grupoId ?? gerarGrupoId();
    // Conta quantos terão o grupoId após o link
    const jaNoGrupo = sorted.filter((x) => x.grupoId === gid).map((x) => x.id);
    const todos = [...new Set([...jaNoGrupo, teId, nextId])];
    for (const id of todos) {
      await onUpdateMetodoGrupo(id, sorted.find((x) => x.id === id)?.metodo ?? 'normal', gid);
    }
  };

  const sairDoGrupo = async (teId: string, grupoId: string) => {
    await onUpdateMetodoGrupo(teId, 'normal', null);
    // Se restar apenas 1 exercício no grupo, dissolve o grupo
    const restantes = sorted.filter((x) => x.grupoId === grupoId && x.id !== teId);
    if (restantes.length === 1) {
      await onUpdateMetodoGrupo(restantes[0].id, restantes[0].metodo, null);
    }
  };

  const desfazerGrupo = async (grupoId: string) => {
    const membros = sorted.filter((x) => x.grupoId === grupoId);
    for (const m of membros) {
      await onUpdateMetodoGrupo(m.id, m.metodo, null);
    }
  };

  return (
    <>
    <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <TreinoDetailHeader
        nome={treino.name}
        objetivo={treino.objetivo ?? ''}
        isSaving={isSaving}
        isExporting={isExporting}
        onSaveAll={handleVoltar}
        onUpdateNome={onUpdateNome}
        onUpdateObjetivo={onUpdateObjetivo}
        onExportar={exportar}
        acaoDeCompartilhar={acaoDeCompartilhar}
      />

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t('treinos.detail.exerciciosDoTreino')}</Text>

        {errorMessage ? <Text style={styles.errorMessage}>{errorMessage}</Text> : null}
        {feedbackMessage ? <Text style={styles.successMessage}>{feedbackMessage}</Text> : null}

        {isLoading ? (
          <View style={styles.carregando} accessibilityLiveRegion="polite">
            <ActivityIndicator color={c.accent} />
            <Text style={styles.emptyState}>{t('treinos.detail.carregandoExercicios')}</Text>
          </View>
        ) : viewModel.emptyStateMessage ? (
          <Text style={styles.emptyState}>{viewModel.emptyStateMessage}</Text>
        ) : (
          blocos.map((bloco, bi) => {
            if (bloco.tipo === 'single') {
              const te = bloco.exercicios[0];
              const vm = viewModel.exercicios.find((x) => x.treinoExercicioId === te.id)!;
              const teIdx = sorted.findIndex((x) => x.id === te.id);
              const next = teIdx < sorted.length - 1 ? sorted[teIdx + 1] : null;
              // Pode vincular com o próximo se houver próximo (mesmo se o próximo já está num grupo)
              const canVincular = !!next;

              return (
                <ExercicioCardTreino
                  key={te.id}
                  item={{ ...vm, metodo: te.metodo, grupoId: te.grupoId, isFirst: bi === 0, isLast: bi === blocos.length - 1 }}
                  seriesRecomendadas={te.seriesRecomendadas}
                  execucoesRecomendadas={te.execucoesRecomendadas}
                  cargaPadrao={te.cargaPadrao}
                  tempoDescansoSegundos={te.tempoDescansoSegundos}
                  execucoesMaximas={te.execucoesMaximas}
                  rirAlvo={te.rirAlvo}
                  onChangeFaixa={onUpdateFaixa ? (max, rir) => { faixaRef.current.set(te.id, { max, rir }); } : undefined}
                  alternativas={alternativasByExercicioId.get(te.exercicioId) ?? []}
                  canVincular={canVincular}
                  onMoveUp={() => { void onMoveUp(te.id); }}
                  onMoveDown={() => { void onMoveDown(te.id); }}
                  onDesvincular={() => { void remover(te); }}
                  onChangeRecs={(series, execucoes, carga, descanso) => {
                    recsRef.current.set(te.id, { series, execucoes, carga, descanso });
                  }}
                  onUpdateMetodo={async (metodo) => {
                    await onUpdateMetodoGrupo(te.id, metodo, te.grupoId);
                  }}
                  onVincular={async () => {
                    if (!next) return;
                    await vincular(te.id, next.id, null);
                  }}
                  onSairDoGrupo={null}
                  onOpenSubstitutoPicker={() => setSubstitutoPickerFor({ exercicioId: te.exercicioId })}
                  onRemoveAlternativa={(altId) => { void onRemoveAlternativa(te.exercicioId, altId); }}
                  onViewMedia={() => setMediaViewerInfo({ name: vm.name, mediaLocal: vm.mediaLocal, mediaOnline: vm.mediaOnline })}
                />
              );
            }

            // Bloco agrupado
            const n = bloco.exercicios.length;
            const color = grupoColor(n);
            const label = grupoLabel(n, t);
            const lastTeIdx = sorted.findIndex((x) => x.id === bloco.exercicios[n - 1].id);
            const nextAfterGrupo = lastTeIdx < sorted.length - 1 ? sorted[lastTeIdx + 1] : null;
            // Unified series/descanso from first exercise in group
            const firstTe = bloco.exercicios[0];
            const grupoSeriesKey  = `grupo_series_${bloco.grupoId}`;
            const grupoDescansoKey = `grupo_descanso_${bloco.grupoId}`;

            return (
              <View key={bloco.grupoId ?? bi} style={[styles.grupoContainer, { borderColor: color }]}>

                {/* ── Group header: label + block move + desfazer ── */}
                <View style={[styles.grupoHeader, { backgroundColor: color }]}>
                  <Text style={styles.grupoHeaderText}>{label}</Text>
                  <View style={styles.grupoHeaderActions}>
                    <Pressable onPress={() => { void onMoveUp(bloco.exercicios[0].id); }}
                      disabled={bi === 0 || isReordering}
                      accessibilityRole="button"
                      accessibilityLabel={t('treinos.detail.moverBlocoCima')}
                      style={[styles.grupoArrowBtn, bi === 0 || isReordering ? styles.dimmed : null]}>
                      <Text style={styles.grupoArrowText}>↑</Text>
                    </Pressable>
                    <Pressable onPress={() => { void onMoveDown(bloco.exercicios[0].id); }}
                      disabled={bi === blocos.length - 1 || isReordering}
                      accessibilityRole="button"
                      accessibilityLabel={t('treinos.detail.moverBlocoBaixo')}
                      style={[styles.grupoArrowBtn, bi === blocos.length - 1 || isReordering ? styles.dimmed : null]}>
                      <Text style={styles.grupoArrowText}>↓</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => { void desfazerGrupo(bloco.grupoId!); }}
                      style={({ pressed }) => [styles.desfazerBtn, pressed ? { opacity: 0.7 } : null]}>
                      <Text style={styles.desfazerBtnText}>{t('treinos.detail.desfazer')}</Text>
                    </Pressable>
                  </View>
                </View>

                {/* ── Unified Series + Descanso ── */}
                <View style={styles.grupoRecs}>
                  <View style={styles.grupoRecCell}>
                    <Text style={[styles.grupoRecLabel, { color }]}>{t('treinos.rec.seriesTodas')}</Text>
                    <TextInput
                      style={[styles.grupoRecInput, { borderColor: color }]}
                      defaultValue={firstTe.seriesRecomendadas != null ? String(firstTe.seriesRecomendadas) : ''}
                      onChangeText={(v) => {
                        recsRef.current.set(grupoSeriesKey, { series: v, execucoes: '', carga: '', descanso: '' });
                        for (const m of bloco.exercicios) {
                          const existing = recsRef.current.get(m.id) ?? { series: '', execucoes: '', carga: '', descanso: '' };
                          recsRef.current.set(m.id, { ...existing, series: v });
                        }
                      }}
                      keyboardType="number-pad"
                      placeholder="—"
                      placeholderTextColor={c.inputPlaceholder}
                    />
                  </View>
                  <View style={styles.grupoRecCell}>
                    <Text style={[styles.grupoRecLabel, { color }]}>{t('treinos.rec.descansoS')}</Text>
                    <TextInput
                      style={[styles.grupoRecInput, { borderColor: color }]}
                      defaultValue={firstTe.tempoDescansoSegundos != null ? String(firstTe.tempoDescansoSegundos) : ''}
                      onChangeText={(v) => {
                        recsRef.current.set(grupoDescansoKey, { series: '', execucoes: '', carga: '', descanso: v });
                        for (const m of bloco.exercicios) {
                          const existing = recsRef.current.get(m.id) ?? { series: '', execucoes: '', carga: '', descanso: '' };
                          recsRef.current.set(m.id, { ...existing, descanso: v });
                        }
                      }}
                      keyboardType="number-pad"
                      placeholder="—"
                      placeholderTextColor={c.inputPlaceholder}
                    />
                  </View>
                </View>

                {/* ── Exercise cards inside group ── */}
                <View style={[styles.grupoBody, { backgroundColor: `${color}12` }]}>
                  {bloco.exercicios.map((te, idx) => {
                    const vm = viewModel.exercicios.find((x) => x.treinoExercicioId === te.id)!;

                    return (
                      <View key={te.id}>
                        {idx > 0 ? (
                          <View style={[styles.grupoDivider, { backgroundColor: color }]} />
                        ) : null}
                        <ExercicioCardTreino
                          item={{ ...vm, metodo: te.metodo, grupoId: te.grupoId, isFirst: bi === 0, isLast: bi === blocos.length - 1 }}
                          seriesRecomendadas={te.seriesRecomendadas}
                          execucoesRecomendadas={te.execucoesRecomendadas}
                          cargaPadrao={te.cargaPadrao}
                          tempoDescansoSegundos={te.tempoDescansoSegundos}
                  execucoesMaximas={te.execucoesMaximas}
                  rirAlvo={te.rirAlvo}
                  onChangeFaixa={onUpdateFaixa ? (max, rir) => { faixaRef.current.set(te.id, { max, rir }); } : undefined}
                          alternativas={alternativasByExercicioId.get(te.exercicioId) ?? []}
                          inGroup
                          isFirstInGroup={idx === 0}
                          isLastInGroup={idx === n - 1}
                          canVincular={false}
                          onMoveUp={() => { void onMoveUp(te.id); }}
                          onMoveDown={() => { void onMoveDown(te.id); }}
                          onMoveUpInGroup={() => { void onMoveUpInGroup(te.id); }}
                          onMoveDownInGroup={() => { void onMoveDownInGroup(te.id); }}
                          onDesvincular={() => { void remover(te); }}
                          onChangeRecs={(_series, execucoes, carga, _descanso) => {
                            const existing = recsRef.current.get(te.id) ?? { series: '', execucoes: '', carga: '', descanso: '' };
                            recsRef.current.set(te.id, { ...existing, execucoes, carga });
                          }}
                          onUpdateMetodo={async (metodo) => {
                            await onUpdateMetodoGrupo(te.id, metodo, te.grupoId);
                          }}
                          onVincular={async () => {}}
                          onSairDoGrupo={async () => {
                            await sairDoGrupo(te.id, bloco.grupoId!);
                          }}
                          onOpenSubstitutoPicker={() => setSubstitutoPickerFor({ exercicioId: te.exercicioId })}
                          onRemoveAlternativa={(altId) => { void onRemoveAlternativa(te.exercicioId, altId); }}
                          onViewMedia={() => setMediaViewerInfo({ name: vm.name, mediaLocal: vm.mediaLocal, mediaOnline: vm.mediaOnline })}
                        />
                      </View>
                    );
                  })}

                  {/* "+ Vincular próximo ao grupo" — group-level, shown once after all cards */}
                  {nextAfterGrupo ? (
                    <Pressable
                      onPress={() => { void vincular(bloco.exercicios[n - 1].id, nextAfterGrupo.id, bloco.grupoId); }}
                      style={({ pressed }) => [styles.vincularAoGrupoBtn, { borderColor: color }, pressed ? { opacity: 0.65 } : null]}
                    >
                      <Text style={[styles.vincularAoGrupoBtnText, { color }]}>{t('treinos.detail.adicionarProximoAoGrupo')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </View>

      {notAddedExercises.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('treinos.detail.adicionarExercicios')}</Text>

          <TextInput
            style={styles.searchInput}
            placeholder={t('treinos.detail.buscarPlaceholder')}
            placeholderTextColor={c.inputPlaceholder}
            value={search}
            onChangeText={(v) => { setSearch(v); setSelected(new Set()); }}
          />

          {selected.size > 0 ? (
            <Pressable
              onPress={() => { void handleAddSelected(); }}
              style={({ pressed }) => [styles.addSelectedBtn, pressed ? { opacity: 0.85 } : null]}
            >
              <Text style={styles.addSelectedBtnText}>{t('treinos.detail.adicionarSelecionados', { count: selected.size })}</Text>
            </Pressable>
          ) : (
            <Text style={styles.helperText}>{t('treinos.detail.toqueParaSelecionar')}</Text>
          )}

          {filteredExercises.length === 0 ? (
            <Text style={styles.emptyState}>
              {search ? t('treinos.detail.nenhumExercicioEncontrado') : t('treinos.detail.todosExerciciosJaEstao')}
            </Text>
          ) : (
            groupedExercises.map(({ group, items }) => (
              <ExercisePickerGroup
                key={group}
                group={group}
                items={items}
                selected={selected}
                forceExpanded={search.length > 0}
                onToggleSelect={toggleSelect}
                onAdd={(id) => { void onAddExercicio(id); }}
                hasSelection={selected.size > 0}
                onViewMedia={(ex) => setMediaViewerInfo({ name: ex.name, mediaLocal: ex.mediaLocal ?? null, mediaOnline: ex.mediaOnline ?? null })}
              />
            ))
          )}
        </View>
      ) : null}

      {substitutoPickerFor ? (
        <SubstitutosPickerModal
          visible
          excludeExercicioId={substitutoPickerFor.exercicioId}
          currentAlternativaIds={new Set((alternativasByExercicioId.get(substitutoPickerFor.exercicioId) ?? []).map((a) => a.id))}
          allExercises={Array.from(exercisesById.values())}
          onAdd={async (altId) => { await onAddAlternativa(substitutoPickerFor.exercicioId, altId); }}
          onClose={() => setSubstitutoPickerFor(null)}
        />
      ) : null}

      {avisarExportacao ? (
        <AvisoNaoSalvo
          mensagem="treinos.naoSalvo.exportar"
          onContinuar={() => { setAvisarExportacao(false); void onExportar(); }}
          onVoltar={() => setAvisarExportacao(false)}
        />
      ) : null}
      {avisarSaida ? (
        <AvisoNaoSalvo mensagem="treinos.naoSalvo.sair" onContinuar={() => { setAvisarSaida(false); onBack(); }} onVoltar={() => setAvisarSaida(false)} />
      ) : null}

      <ConfirmDialog
        visible={sessaoConflito !== null}
        title={t('treinos.detail.sessaoConflito.title')}
        message={t('treinos.detail.sessaoConflito.message', { nome: sessaoConflito?.nome ?? '' })}
        confirmLabel={t('treinos.detail.sessaoConflito.confirmLabel')}
        cancelLabel={t(sessaoConflito?.aoVoltar
          ? 'treinos.detail.sessaoConflito.descartarLabel'
          : 'treinos.detail.sessaoConflito.cancelLabel')}
        destructive
        onConfirm={() => {
          const conflito = sessaoConflito;
          setSessaoConflito(null);
          if (conflito) {
            void (async () => {
              await cancelarSessao(conflito.id);
              await performSave(conflito.aoVoltar);
            })();
          }
        }}
        onCancel={() => {
          const aoVoltar = sessaoConflito?.aoVoltar;
          setSessaoConflito(null);
          if (aoVoltar) onBack();
          else onGoToSessao();
        }}
      />
    </ScrollView>
    {remocaoPendente ? (
      <AvisoExercicioRemovido remocao={remocaoPendente} onDesfazer={() => {
        // O cartão volta com o que está salvo, que inclui o que estava digitado ao remover.
        recsRef.current.delete(remocaoPendente.id);
        faixaRef.current.delete(remocaoPendente.id);
        void onDesfazerRemocao?.();
      }} />
    ) : null}
    {treinoExercicios.length > 0 ? (
      <TreinoDetailRodape salvando={isSaving} naoSalvou={naoSalvou} onSalvar={() => { void handleSaveAll(); }} onComecar={onComecar ? comecar : undefined}
        getSessaoAtiva={getSessaoAtiva} onGoToSessao={onGoToSessao} />
    ) : null}
    </KeyboardAvoidingView>
    {mediaViewerInfo ? (
      <ExerciseMediaViewer
        visible
        exercicioNome={mediaViewerInfo.name}
        mediaLocal={mediaViewerInfo.mediaLocal}
        mediaOnline={mediaViewerInfo.mediaOnline}
        onClose={() => setMediaViewerInfo(null)}
      />
    ) : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 18 },
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 14, borderWidth: 1, borderColor: c.cardBorder },
    sectionTitle: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    helperText: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    emptyState: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    carregando: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
    errorMessage: { color: c.error, fontSize: 14, fontWeight: '600' },
    successMessage: { color: c.success, fontSize: 14, fontWeight: '600' },
    searchInput: { height: 44, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, paddingHorizontal: 14, color: c.inputText, fontSize: 14 },
    addSelectedBtn: { backgroundColor: c.hero, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
    addSelectedBtnText: { color: c.heroText, fontSize: 14, fontWeight: '700' },
    // Group visual blocks
    grupoContainer: { borderRadius: 16, borderWidth: 3, overflow: 'hidden' },
    grupoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 6 },
    grupoHeaderText: { color: '#fff', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, flex: 1 },
    grupoHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    grupoArrowBtn: { width: 44, height: 44, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.22)', alignItems: 'center', justifyContent: 'center' },
    grupoArrowText: { color: '#fff', fontSize: 13, fontWeight: '800' },
    desfazerBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.22)' },
    desfazerBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    // Series/Descanso strip — card-coloured background with group-colour accents (set via inline style)
    grupoRecs: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: c.card },
    grupoRecCell: { flex: 1, gap: 4 },
    grupoRecLabel: { fontSize: 9, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    grupoRecInput: { height: 38, borderRadius: 8, backgroundColor: c.inputBg, textAlign: 'center', color: c.inputText, fontSize: 15, fontWeight: '700', borderWidth: 2 },
    grupoBody: { padding: 8, gap: 0 },
    grupoDivider: { height: 2, opacity: 0.35, marginVertical: 6, marginHorizontal: 4 },
    vincularAoGrupoBtn: { marginTop: 8, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center' },
    vincularAoGrupoBtnText: { fontSize: 12, fontWeight: '700' },
    flex1: { flex: 1 },
    dimmed: { opacity: 0.3 },
  });
}
