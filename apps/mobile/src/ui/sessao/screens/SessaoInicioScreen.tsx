import { type ReactNode, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SugestaoTreino } from '../../../application/sessoes/use-cases/SugerirTreinoUseCase';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { CicloSemanaCard } from '../components/CicloSemanaCard';

interface Props {
  treinos: TreinoPrimitives[];
  treinosComExercicios: Set<string>;
  sugestao: SugestaoTreino | null;
  hojeEhDescanso?: boolean;
  errorMessage: string | null;
  isIniciando: boolean;
  onIniciar: (treinoId: string) => Promise<void>;
  onIniciarLivre: () => Promise<void>;
  onGoToTreinos?: () => void;
  /** Atalhos para o personal, para quem tem um. */
  cartaoDoPersonal?: ReactNode;
}

function labelUltimaSessao(ultimaSessao: string | null, t: ReturnType<typeof useT>): string {
  if (!ultimaSessao) return t('sessao.inicio.nuncaFeito');
  // Dias-calendário LOCAIS, não floor de 24h: treino ontem às 22h visto hoje
  // às 8h é "Ontem" (floor dava 0 → "Hoje").
  const inicioDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((inicioDoDia(new Date()) - inicioDoDia(new Date(ultimaSessao))) / 86_400_000);
  if (dias <= 0) return t('sessao.inicio.hoje');
  if (dias === 1) return t('sessao.inicio.ontem');
  return t('sessao.inicio.haDias', { count: dias });
}

export function SessaoInicioScreen({ treinos, treinosComExercicios, sugestao, hojeEhDescanso = false, errorMessage, isIniciando, onIniciar, onIniciarLivre, onGoToTreinos, cartaoDoPersonal }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>{t('sessao.inicio.eyebrow')}</Text>
        <Text style={styles.title}>{t('sessao.inicio.title')}</Text>
        <Text style={styles.description}>
          {t('sessao.inicio.description')}
        </Text>
      </View>

      <CicloSemanaCard />
      {cartaoDoPersonal}

      <View style={styles.livreCard}>
        <Text style={styles.livreTitulo}>{t('sessao.inicio.sessaoLivreTitulo')}</Text>
        <Text style={styles.livreDesc}>{t('sessao.inicio.sessaoLivreDesc')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => { void onIniciarLivre(); }}
          disabled={isIniciando}
          style={({ pressed }) => [
            styles.livreBtn,
            pressed && !isIniciando ? { opacity: 0.85 } : null,
            isIniciando ? styles.livreBtnDisabled : null,
          ]}
        >
          <Text style={styles.livreBtnText}>{t('sessao.inicio.comecarLivre')}</Text>
        </Pressable>
      </View>

      {sugestao ? (
        <View style={styles.sugestaoCard}>
          <View style={styles.sugestaoInfo}>
            <Text style={styles.sugestaoLabel}>
              {sugestao.fonte === 'plano' ? t('sessao.inicio.planejadoParaHoje') : t('sessao.inicio.sugeridoParaHoje')}
            </Text>
            <Text style={styles.sugestaoNome} numberOfLines={1}>{sugestao.treino.name}</Text>
            {sugestao.treino.objetivo ? (
              <Text style={styles.sugestaoObjetivo} numberOfLines={1}>{sugestao.treino.objetivo}</Text>
            ) : null}
            <Text style={styles.sugestaoUltimo}>{labelUltimaSessao(sugestao.ultimaSessao, t)}</Text>
          </View>
          <Pressable
            onPress={() => { void onIniciar(sugestao.treino.id); }}
            disabled={isIniciando || !treinosComExercicios.has(sugestao.treino.id)}
            style={({ pressed }) => [
              styles.sugestaoBtn,
              pressed ? { opacity: 0.85 } : null,
              !treinosComExercicios.has(sugestao.treino.id) ? { opacity: 0.45 } : null,
            ]}
          >
            <Text style={styles.sugestaoBtnText}>{t('sessao.inicio.comecar')}</Text>
          </Pressable>
        </View>
      ) : null}

      {hojeEhDescanso && !sugestao ? (
        <View style={styles.livreCard}>
          <Text style={styles.livreTitulo}>{t('sessao.inicio.descansoTitulo')}</Text>
          <Text style={styles.livreDesc}>{t(treinos.length ? 'sessao.inicio.descansoDesc' : 'sessao.inicio.descansoDescSemTreinos')}</Text>
        </View>
      ) : null}

      {errorMessage ? <Text style={styles.errorMessage}>{errorMessage}</Text> : null}

      {treinos.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>{t('sessao.inicio.nenhumTreino')}</Text>
          <Text style={styles.emptyText}>
            {t('sessao.inicio.nenhumTreinoDesc')}
          </Text>
          {onGoToTreinos ? (
            <Pressable
              accessibilityRole="button"
              onPress={onGoToTreinos}
              style={({ pressed }) => [styles.emptyCta, pressed ? { opacity: 0.85 } : null]}
            >
              <Text style={styles.emptyCtaText}>{t('sessao.inicio.irParaTreinos')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.listCard}>
          <Text style={styles.sectionTitle}>{t('sessao.inicio.escolhaTreino')}</Text>
          {treinos.map((treino) => {
            const semExercicios = !treinosComExercicios.has(treino.id);
            const buttonDisabled = isIniciando || semExercicios;
            return (
              <View key={treino.id} style={styles.treinoCard}>
                <View style={styles.treinoInfo}>
                  <Text style={styles.treinoName}>{treino.name}</Text>
                  {treino.objetivo ? (
                    <Text style={styles.treinoObjetivo}>{treino.objetivo}</Text>
                  ) : null}
                  {semExercicios ? (
                    <Text style={styles.treinoSemExercicios}>{t('sessao.inicio.semExercicios')}</Text>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => { void onIniciar(treino.id); }}
                  disabled={buttonDisabled}
                  style={({ pressed }) => [
                    styles.iniciarButton,
                    pressed && !buttonDisabled ? styles.iniciarButtonPressed : null,
                    buttonDisabled ? styles.iniciarButtonDisabled : null,
                  ]}
                >
                  <Text style={styles.iniciarButtonText}>
                    {isIniciando ? t('sessao.inicio.iniciando') : t('sessao.inicio.comecar')}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 40, gap: 18 },
    sugestaoCard: { backgroundColor: c.card, borderRadius: 20, padding: 18, borderWidth: 2, borderColor: c.accent, flexDirection: 'row', alignItems: 'center', gap: 14 },
    sugestaoInfo: { flex: 1, minWidth: 0, gap: 2 },
    sugestaoLabel: { color: c.accentInk, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
    sugestaoNome: { color: c.textPrimary, fontSize: 17, fontWeight: '800', marginTop: 2 },
    sugestaoObjetivo: { color: c.textLabel, fontSize: 13 },
    sugestaoUltimo: { color: c.textSecondary, fontSize: 12, marginTop: 4 },
    sugestaoBtn: { flexShrink: 0, backgroundColor: c.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14 },
    sugestaoBtnText: { color: c.accentText, fontSize: 14, fontWeight: '800' },
    heroCard: { backgroundColor: c.hero, borderRadius: 24, padding: 22, gap: 10 },
    eyebrow: { color: c.heroSubtext, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
    title: { color: c.heroText, fontSize: 30, fontWeight: '800' },
    description: { color: c.heroDescription, fontSize: 15, lineHeight: 22 },
    errorMessage: { color: c.error, fontSize: 14, fontWeight: '600', paddingHorizontal: 4 },
    livreCard: { backgroundColor: c.card, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: c.cardBorder, gap: 8 },
    livreTitulo: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    livreDesc: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    livreBtn: { backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14, alignItems: 'center', marginTop: 4 },
    livreBtnDisabled: { opacity: 0.5 },
    livreBtnText: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
    emptyCard: { backgroundColor: c.card, borderRadius: 24, padding: 28, borderWidth: 1, borderColor: c.cardBorder, gap: 10, alignItems: 'center' },
    emptyTitle: { color: c.textPrimary, fontSize: 20, fontWeight: '800', textAlign: 'center' },
    emptyText: { color: c.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    emptyCta: { backgroundColor: c.accent, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 14, marginTop: 8 },
    emptyCtaText: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    listCard: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 14, borderWidth: 1, borderColor: c.cardBorder },
    sectionTitle: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    treinoCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.cardAlt, borderRadius: 16, padding: 16, gap: 12 },
    treinoInfo: { flex: 1, minWidth: 0 },
    treinoName: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
    treinoObjetivo: { color: c.textLabel, fontSize: 13, marginTop: 2 },
    treinoSemExercicios: { color: c.error, fontSize: 12, marginTop: 3 },
    iniciarButton: { flexShrink: 0, backgroundColor: c.accent, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
    iniciarButtonPressed: { opacity: 0.85 },
    iniciarButtonDisabled: { opacity: 0.5 },
    iniciarButtonText: { color: c.accentText, fontSize: 14, fontWeight: '800' },
  });
}
