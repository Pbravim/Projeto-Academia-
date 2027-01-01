import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { SubstituirFichaPlanejada } from '../../prescricoes/SubstituirFichaPlanejada';
import { AreaComTecladoSoAndroid } from '../../shared/components/AreaComTecladoSoAndroid';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useLocale, useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';
import { PlanoPickerModal } from '../components/PlanoPickerModal';
import { PlanoSemanalCard } from '../components/PlanoSemanalCard';
import type { PlanoControllerState } from '../hooks/usePlanoController';
import type { TreinoListControllerState } from '../hooks/useTreinoListController';
import { buildTreinoListViewModel } from '../presenters/buildTreinoListViewModel';
import { treinoCardMeta } from '../presenters/treinoCardMeta';

interface TreinoListScreenProps extends TreinoListControllerState {
  plano: PlanoControllerState;
  onImportar: () => void;
  fichasRecebidas?: React.ReactNode;
  onAbrirFichaPlanejada?: (id: string) => void;
  resumoCiclo?: string | null;
  onEditarPlano?: () => void;
}

export function TreinoListScreen({
  draft,
  treinos,
  treinosVazios,
  resumos,
  errorMessage,
  feedbackMessage,
  isLoading,
  isSubmitting,
  deletingId,
  duplicandoId,
  arquivandoId,
  feedbackArquivo,
  onChangeField,
  onSubmit,
  onDelete,
  onDuplicate,
  onSetArquivado,
  onSelectTreino,
  plano,
  onImportar,
  fichasRecebidas,
  onAbrirFichaPlanejada,
  resumoCiclo,
  onEditarPlano,
}: TreinoListScreenProps) {
  const canSubmit = draft.name.trim().length > 0 && !isSubmitting;
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [mostrarArquivados, setMostrarArquivados] = useState(false);
  const ativos = treinos.filter((treino) => !treino.arquivado);
  const visiveis = mostrarArquivados ? treinos.filter((treino) => treino.arquivado) : ativos;
  const viewModel = buildTreinoListViewModel(visiveis, locale);
  const primeiraFicha = !mostrarArquivados && treinos.length === 0;
  const emptyStateMessage = primeiraFicha
    ? viewModel.emptyStateMessage
    : t(mostrarArquivados ? 'treinos.list.arquivo.semArquivados' : 'treinos.list.arquivo.semAtivos');
  const acaoArquivo = t(mostrarArquivados ? 'treinos.list.arquivo.restaurar' : 'treinos.list.arquivo.arquivar');
  const nameInputRef = useRef<TextInput>(null);
  // Excluir é destrutivo (leva a configuração de exercícios junto) — 1 toque
  // acidental não pode deletar; reset/import/deletar sessão já confirmam.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // #116: o formulário de criação só aparece sob demanda; rascunho digitado, envio e o retorno dele ficam visíveis.
  const [formAberto, setFormAberto] = useState(false);
  const focarAoAbrir = useRef(false);
  // Fechado pelo voltar do Android: o rascunho fica guardado e reaparece ao reabrir.
  const [recolhido, setRecolhido] = useState(false);
  const mostrarFormulario = !recolhido
    && (formAberto || draft.name.length > 0 || isSubmitting || Boolean(errorMessage || feedbackMessage));
  useEffect(() => {
    if (isSubmitting || errorMessage || feedbackMessage) setRecolhido(false);
  }, [isSubmitting, errorMessage, feedbackMessage]);
  useFecharComVoltar(mostrarFormulario, () => {
    if (isSubmitting) return;
    setFormAberto(false);
    setRecolhido(true);
  });
  const abrirFormulario = () => {
    focarAoAbrir.current = true;
    setRecolhido(false);
    setFormAberto(true);
  };
  useEffect(() => {
    if (mostrarFormulario && focarAoAbrir.current) {
      focarAoAbrir.current = false;
      nameInputRef.current?.focus();
    }
  }, [mostrarFormulario]);
  // Fecha quando o treino criado entra na lista.
  const totalTreinos = useRef(treinos.length);
  useEffect(() => {
    if (treinos.length > totalTreinos.current) setFormAberto(false);
    totalTreinos.current = treinos.length;
  }, [treinos.length]);

  useEffect(() => {
    if (feedbackArquivo && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(feedbackArquivo.mensagem);
    }
  }, [feedbackArquivo]);

  return (
    <>
    <AreaComTecladoSoAndroid style={styles.screen}>
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets style={styles.screen} contentContainerStyle={styles.content}>
      {fichasRecebidas}
      <PlanoSemanalCard
        plano={plano.plano}
        diasConectados={plano.diasConectados}
        treinos={treinos}
        isLoading={plano.isLoading}
        onSelectDia={plano.onSelectDia}
        onAbrirFichaPlanejada={onAbrirFichaPlanejada}
        resumoCiclo={resumoCiclo}
        onEditarPlano={onEditarPlano}
      />
      {plano.errorMessage ? (
        <Text style={styles.errorMessage}>{plano.errorMessage}</Text>
      ) : null}

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>{t('treinos.list.eyebrow')}</Text>
        <Text style={styles.title}>{t('treinos.list.title')}</Text>
        <Text style={styles.description}>
          {t('treinos.list.description')}
        </Text>
      </View>

      {treinos.length === 0 && !isLoading ? (
        <View testID="treinos-vazio" style={styles.emptyState}>
          <Text style={styles.emptyStateTitle}>{t('treinos.list.emptyStateTitle')}</Text>
          <Text style={styles.emptyStateBody}>
            {t('treinos.list.emptyStateBody')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={abrirFormulario}
            style={({ pressed }) => [styles.emptyStateCta, pressed ? { opacity: 0.85 } : null]}
          >
            <Text style={styles.emptyStateCtaText}>{t('treinos.list.emptyStateCta')}</Text>
          </Pressable>
        </View>
      ) : null}

      <View testID="treinos-formulario" style={styles.formCard}>
        <View style={styles.formCardHeader}>
          {mostrarFormulario ? (
            <Text style={styles.sectionTitle}>{t('treinos.list.novoTreino')}</Text>
          ) : (
            <Pressable accessibilityRole="button" onPress={abrirFormulario} style={({ pressed }) => [styles.emptyStateCta, styles.novoTreinoButton, pressed ? { opacity: 0.85 } : null]}>
              <Text style={styles.emptyStateCtaText}>{t('treinos.list.novoTreino')}</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" onPress={onImportar} style={({ pressed }) => [styles.importarButton, pressed ? { opacity: 0.85 } : null]}>
            <Text style={styles.importarButtonText}>{t('treinos.list.importarTreino')}</Text>
          </Pressable>
        </View>

        {mostrarFormulario ? (
          <>
          <Field
            ref={nameInputRef}
            label={t('treinos.list.nameLabel')}
            placeholder={t('treinos.list.namePlaceholder')}
            value={draft.name}
            onChangeText={(v) => onChangeField('name', v)}
            onSubmitEditing={() => {
              if (canSubmit) void onSubmit();
            }}
            editable={!isSubmitting}
            required
            styles={styles}
            placeholderTextColor={c.inputPlaceholder}
          />

          <ObjetivoPicker
            value={draft.objetivo}
            onChange={(v) => onChangeField('objetivo', v)}
            editable={!isSubmitting}
            styles={styles}
            placeholderTextColor={c.inputPlaceholder}
          />

          {errorMessage ? (
            <Text style={styles.errorMessage}>{errorMessage}</Text>
          ) : null}
          {feedbackMessage ? (
            <Text style={styles.successMessage}>{feedbackMessage}</Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void onSubmit();
            }}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed ? styles.primaryButtonPressed : null,
              !canSubmit ? styles.primaryButtonDisabled : null,
            ]}
            disabled={!canSubmit}
          >
            <Text style={styles.primaryButtonText}>
              {isSubmitting ? t('treinos.list.criando') : t('treinos.list.criarTreino')}
            </Text>
          </Pressable>
          </>
        ) : null}
      </View>

      <View style={styles.listCard}>
        <Text style={styles.sectionTitle}>{t('treinos.list.treinosCriados')}</Text>

        <View accessibilityRole="tablist" style={styles.arquivoTabs}>
          {[false, true].map((arquivados) => (
            <Pressable
              key={String(arquivados)}
              accessibilityRole="tab"
              accessibilityState={{ selected: mostrarArquivados === arquivados }}
              onPress={() => setMostrarArquivados(arquivados)}
              style={[styles.arquivoTab, mostrarArquivados === arquivados && styles.arquivoTabSelecionada]}
            >
              <Text style={styles.duplicateButtonText}>
                {t(arquivados ? 'treinos.list.arquivo.arquivados' : 'treinos.list.arquivo.ativos')}
              </Text>
            </Pressable>
          ))}
        </View>
        {feedbackArquivo ? (
          <Text accessibilityLiveRegion="polite" style={feedbackArquivo.erro ? styles.errorMessage : styles.successMessage}>
            {feedbackArquivo.mensagem}
          </Text>
        ) : null}

        {isLoading ? (
          <ActivityIndicator
            size="small"
            color={c.accent}
            style={styles.loading}
          />
        ) : viewModel.emptyStateMessage ? (
          <View style={styles.emptyStateBox}>
            {primeiraFicha ? (
              <>
                <Text style={styles.emptyStateIcon}>↑</Text>
                <Text style={styles.emptyStateTitle}>{t('treinos.list.criePrimeiroTreino')}</Text>
              </>
            ) : null}
            <Text style={styles.emptyState}>{emptyStateMessage}</Text>
          </View>
        ) : (
          viewModel.cards.map((card) => (
            <View key={card.id} testID={`treino-card-${card.id}`} style={styles.treinoCard}>
              <Pressable
                accessibilityRole="link"
                onPress={() => onSelectTreino(visiveis.find((treino) => treino.id === card.id)!)}
                style={({ pressed }) => [styles.treinoCardContent, pressed && styles.treinoCardPressed]}
              >
                <View>
                  <Text style={styles.treinoTitle}>{card.title}</Text>
                  <Text style={styles.treinoSubtitle}>{card.subtitle}</Text>
                  {treinoCardMeta(resumos?.[card.id], locale) ? (
                    <Text style={styles.treinoMeta}>{treinoCardMeta(resumos?.[card.id], locale)}</Text>
                  ) : null}
                </View>
                <Text style={styles.treinoArrow}>›</Text>
              </Pressable>

              <View style={styles.cardActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    void onDuplicate(card.id);
                  }}
                  disabled={duplicandoId !== null || deletingId !== null || arquivandoId != null}
                  style={({ pressed }) => [
                    styles.duplicateButton,
                    pressed ? styles.duplicateButtonPressed : null,
                    duplicandoId === card.id
                      ? styles.duplicateButtonLoading
                      : null,
                  ]}
                >
                  <Text style={styles.duplicateButtonText}>
                    {duplicandoId === card.id ? t('treinos.list.duplicando') : t('treinos.list.duplicar')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${acaoArquivo} ${card.title}`}
                  disabled={arquivandoId != null || deletingId !== null || duplicandoId !== null}
                  onPress={() => {
                    void onSetArquivado(card.id, !mostrarArquivados);
                  }}
                  style={[styles.duplicateButton, styles.arquivoAction]}
                >
                  <Text style={styles.duplicateButtonText}>
                    {arquivandoId === card.id ? t('treinos.list.arquivo.salvando') : acaoArquivo}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setConfirmDeleteId(card.id);
                  }}
                  disabled={deletingId !== null || duplicandoId !== null || arquivandoId != null}
                  style={({ pressed }) => [
                    styles.deleteButton,
                    pressed ? styles.deleteButtonPressed : null,
                    deletingId === card.id ? styles.deleteButtonLoading : null,
                  ]}
                >
                  <Text style={styles.deleteButtonText}>
                    {deletingId === card.id ? t('treinos.list.excluindo') : t('common.delete')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </View>
    </ScrollView>
    </AreaComTecladoSoAndroid>

    <EditarDiaDoPlano plano={plano} treinos={ativos} treinosVazios={treinosVazios} />

    <ConfirmDialog
      visible={confirmDeleteId !== null}
      title={t('treinos.list.confirmDeleteTitle')}
      message={t('treinos.list.confirmDeleteMessage')}
      confirmLabel={t('common.delete')}
      destructive
      onConfirm={() => {
        const id = confirmDeleteId;
        setConfirmDeleteId(null);
        if (id) void onDelete(id);
      }}
      onCancel={() => setConfirmDeleteId(null)}
    />
    </>
  );
}

function EditarDiaDoPlano({ plano, treinos, treinosVazios }: {
  plano: PlanoControllerState; treinos: TreinoPrimitives[]; treinosVazios: Set<string>;
}) {
  const { diaSelecionado: dia, diasConectados, substituicoes, onClosePicker } = plano;
  if (!dia) return null;
  const ficha = diasConectados?.[dia];
  if (ficha?.aguardandoSubstituicao && ficha.prescricaoId && substituicoes) {
    return <SubstituirFichaPlanejada key={`${dia}-${ficha.prescricaoId}`} dia={dia}
      fichaOriginal={{ id: ficha.prescricaoId, nome: ficha.nome }} treinosLocais={treinos.filter(({ id }) => !treinosVazios.has(id))}
      acoes={substituicoes} onClose={onClosePicker} />;
  }
  return <PlanoPickerModal dia={dia} treinos={treinos} treinosVazios={treinosVazios} treinoAtualId={plano.plano[dia]}
    diasConectados={diasConectados} onSelect={plano.onSetTreino} onClose={onClosePicker} />;
}

interface ObjetivoPickerProps {
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
  styles: ReturnType<typeof makeStyles>;
  placeholderTextColor: string;
}

function ObjetivoPicker({
  value,
  onChange,
  editable,
  styles,
  placeholderTextColor,
}: ObjetivoPickerProps) {
  const c = useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [customText, setCustomText] = useState('');

  const OBJETIVOS = [
    t('treinos.list.objetivoPicker.options.hipertrofia'),
    t('treinos.list.objetivoPicker.options.forca'),
    t('treinos.list.objetivoPicker.options.resistencia'),
    t('treinos.list.objetivoPicker.options.emagrecimento'),
    t('treinos.list.objetivoPicker.options.mobilidade'),
    t('treinos.list.objetivoPicker.options.reabilitacao'),
    t('treinos.list.objetivoPicker.options.condicionamento'),
  ];

  const isCustom =
    value !== '' && value !== '__outro__' && !OBJETIVOS.includes(value);
  const displayValue = value === '__outro__' || value === '' ? null : value;

  function select(opt: string) {
    if (!editable) return;
    onChange(opt);
    setOpen(false);
  }

  function confirmCustom() {
    const trimmed = customText.trim();
    if (!trimmed) return;
    onChange(trimmed);
    setCustomText('');
    setOpen(false);
  }

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>
        {t('treinos.list.objetivoPicker.label')}{' '}
        <Text style={[styles.weightRegular, { color: c.textSecondary }]}>
          {t('treinos.list.objetivoPicker.opcional')}
        </Text>
      </Text>
      <Pressable
        onPress={() => editable && setOpen(true)}
        style={[styles.selectTrigger, !editable ? styles.dimmedSoft : null]}
      >
        <Text
          style={[
            styles.selectValue,
            !displayValue ? styles.selectPlaceholder : null,
          ]}
        >
          {displayValue ?? t('treinos.list.objetivoPicker.selecionar')}
        </Text>
        <Text style={styles.selectChevron}>▼</Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <AreaComTecladoSoAndroid style={styles.janela}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{t('treinos.list.objetivoPicker.sheetTitle')}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
            {OBJETIVOS.map((opt) => {
              const active = value === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => select(opt)}
                  style={({ pressed }) => [
                    styles.sheetRow,
                    pressed ? { backgroundColor: c.cardAlt } : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.sheetRowText,
                      active ? styles.sheetRowActive : null,
                    ]}
                  >
                    {opt}
                  </Text>
                  {active ? <Text style={styles.sheetCheck}>✓</Text> : null}
                </Pressable>
              );
            })}
            <View style={styles.sheetDivider} />
            <Text style={styles.sheetSectionLabel}>{t('treinos.objetivo.outroPersonalizado')}</Text>
            {isCustom ? (
              <View style={styles.sheetRow}>
                <Text style={[styles.sheetRowText, styles.sheetRowActive]}>
                  {value}
                </Text>
                <Text style={styles.sheetCheck}>✓</Text>
              </View>
            ) : null}
            <View style={styles.customInputRow}>
              <TextInput
                style={styles.customInput}
                placeholder={t('treinos.objetivo.digitePlaceholder')}
                placeholderTextColor={placeholderTextColor}
                value={customText}
                onChangeText={setCustomText}
                onSubmitEditing={confirmCustom}
                returnKeyType="done"
              />
              <Pressable onPress={confirmCustom} style={styles.addCustomBtn}>
                <Text style={styles.addCustomBtnText}>{t('common.ok')}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
        </AreaComTecladoSoAndroid>
      </Modal>
    </View>
  );
}

interface FieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSubmitEditing?: () => void;
  editable: boolean;
  required?: boolean;
  styles: ReturnType<typeof makeStyles>;
  placeholderTextColor: string;
}

const Field = React.forwardRef<TextInput, FieldProps>(function Field(
  { label, placeholder, value, onChangeText, onSubmitEditing, editable, required, styles, placeholderTextColor },
  ref,
) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}{required ? <Text style={styles.requiredMark}> *</Text> : null}</Text>
      <TextInput
        ref={ref}
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        editable={editable}
        returnKeyType="done"
      />
    </View>
  );
});

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: {
      paddingHorizontal: 20,
      paddingTop: 24,
      paddingBottom: 40,
      gap: 18,
    },
    heroCard: {
      backgroundColor: c.hero,
      borderRadius: 24,
      padding: 22,
      gap: 10,
    },
    eyebrow: {
      color: c.heroSubtext,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    title: { color: c.heroText, fontSize: 30, fontWeight: '800' },
    description: { color: c.heroDescription, fontSize: 15, lineHeight: 22 },
    formCard: {
      backgroundColor: c.card,
      borderRadius: 24,
      padding: 20,
      gap: 14,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    listCard: {
      backgroundColor: c.card,
      borderRadius: 24,
      padding: 20,
      gap: 14,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    sectionTitle: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    formCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    importarButton: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder },
    novoTreinoButton: { marginTop: 0 },
    importarButtonText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    field: { gap: 6 },
    fieldLabel: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    requiredMark: { color: c.error, fontSize: 13, fontWeight: '700' },
    input: {
      minHeight: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.inputBorder,
      backgroundColor: c.inputBg,
      paddingHorizontal: 14,
      color: c.inputText,
      fontSize: 15,
    },
    selectTrigger: {
      height: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.inputBorder,
      backgroundColor: c.inputBg,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    selectValue: { flex: 1, color: c.inputText, fontSize: 15 },
    selectPlaceholder: { color: c.inputPlaceholder },
    selectChevron: { color: c.textSecondary, fontSize: 12, marginLeft: 8 },
    janela: { flex: 1 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingBottom: 32,
      maxHeight: '60%',
    },
    sheetHandle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.cardBorder,
      alignSelf: 'center',
      marginTop: 10,
      marginBottom: 4,
    },
    sheetTitle: {
      color: c.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.cardBorder,
    },
    sheetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.cardBorder,
    },
    sheetRowText: { flex: 1, color: c.textPrimary, fontSize: 15 },
    sheetRowActive: { color: c.accentInk, fontWeight: '700' },
    sheetCheck: { color: c.accentInk, fontSize: 16, fontWeight: '800' },
    sheetDivider: {
      height: 1,
      backgroundColor: c.cardBorder,
      marginVertical: 4,
    },
    sheetSectionLabel: {
      color: c.textSecondary,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 6,
    },
    customInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 20,
      paddingVertical: 12,
    },
    customInput: {
      flex: 1,
      height: 42,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.inputBorder,
      backgroundColor: c.inputBg,
      paddingHorizontal: 12,
      color: c.inputText,
      fontSize: 14,
    },
    addCustomBtn: {
      height: 42,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: c.hero,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addCustomBtnText: { color: c.heroText, fontSize: 13, fontWeight: '700' },
    errorMessage: { color: c.error, fontSize: 14, fontWeight: '600' },
    successMessage: { color: c.success, fontSize: 14, fontWeight: '600' },
    primaryButton: {
      minHeight: 50,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accent,
    },
    primaryButtonPressed: { opacity: 0.9 },
    primaryButtonDisabled: { opacity: 0.6 },
    primaryButtonText: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    loading: { marginVertical: 12 },
    emptyState: { backgroundColor: c.card, borderRadius: 16, padding: 20, gap: 8, alignItems: 'center' },
    emptyStateTitle: { color: c.textPrimary, fontSize: 18, fontWeight: '800', textAlign: 'center' },
    emptyStateBody: { color: c.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    emptyStateCta: {
      marginTop: 8,
      alignSelf: 'center',
      backgroundColor: c.accent,
      borderRadius: 12,
      paddingHorizontal: 18,
      paddingVertical: 10,
    },
    emptyStateCtaText: {
      color: c.accentText,
      fontSize: 14,
      fontWeight: '700',
    },
    emptyStateBox: { alignItems: 'center', paddingVertical: 16, gap: 6 },
    emptyStateIcon: { color: c.accentInk, fontSize: 28, fontWeight: '800' },
    treinoCard: {
      borderRadius: 18,
      padding: 16,
      backgroundColor: c.cardAlt,
      gap: 10,
    },
    treinoCardPressed: { opacity: 0.8 },
    treinoCardContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    treinoTitle: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    treinoMeta: { color: c.textLabel, fontSize: 12, marginTop: 2 },
    treinoSubtitle: {
      color: c.textLabel,
      fontSize: 14,
      fontWeight: '600',
      marginTop: 2,
    },
    treinoArrow: { color: c.textLabel, fontSize: 22, fontWeight: '700' },
    cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    arquivoTabs: { flexDirection: 'row', gap: 8 },
    arquivoTab: {
      minHeight: 44,
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    arquivoTabSelecionada: { backgroundColor: c.cardAlt, borderColor: c.accentInk },
    arquivoAction: { minHeight: 44, justifyContent: 'center' },
    duplicateButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: c.cardAlt,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    duplicateButtonPressed: { opacity: 0.75 },
    duplicateButtonLoading: { opacity: 0.5 },
    duplicateButtonText: {
      color: c.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    deleteButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: c.errorBg,
    },
    deleteButtonPressed: { opacity: 0.75 },
    deleteButtonLoading: { opacity: 0.5 },
    deleteButtonText: { color: c.error, fontSize: 13, fontWeight: '700' },
    weightRegular: { fontWeight: '400' },
    dimmedSoft: { opacity: 0.6 },
  });
}
