import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { DIAS_SEMANA, diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { DiasConectados, PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { SecondaryButton } from '../../shared/components/SecondaryButton';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  plano: PlanoSemanal;
  diasConectados?: DiasConectados;
  treinos: TreinoPrimitives[];
  isLoading: boolean;
  onSelectDia: (dia: DiaSemana) => void;
  onAbrirFichaPlanejada?: (id: string) => void;
}

export function PlanoSemanalCard({ plano, diasConectados, treinos, isLoading, onSelectDia, onAbrirFichaPlanejada }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const hoje = diaSemanaHoje();
  const diaHoje = diasConectados?.[hoje];
  const fichaHoje = diaHoje?.prescricaoId;
  const treinoMap = useMemo(() => new Map(treinos.map((tr) => [tr.id, tr])), [treinos]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{t('treinos.plano.title')}</Text>
      {isLoading ? (
        <ActivityIndicator size="small" color={c.accent} style={styles.loader} />
      ) : (
      <View style={styles.row}>
        {DIAS_SEMANA.map((dia) => {
          const treinoId = plano[dia];
          const conectado = diasConectados?.[dia];
          const nomeTreinoLocal = treinoId ? treinoMap.get(treinoId)?.name : undefined;
          const pendente = Boolean(conectado?.aguardandoSubstituicao);
          const nomeTreino = pendente ? null : conectado ? conectado.nome : nomeTreinoLocal;
          const rotuloDia = t(`treinos.plano.dia.${dia}`);
          const rotuloTreino = pendente ? t('treinos.plano.aguardandoSubstituicao') : nomeTreino || t('treinos.plano.descanso');
          const isHoje = dia === hoje;

          return (
            <Pressable
              key={dia}
              accessibilityRole="button"
              accessibilityLabel={`${rotuloDia} · ${rotuloTreino}`}
              onPress={() => onSelectDia(dia)}
              style={({ pressed }) => [
                styles.cell,
                isHoje ? styles.cellHoje : null,
                pressed ? styles.cellPressed : null,
              ]}
            >
              <Text style={[styles.dayLabel, isHoje ? styles.dayLabelHoje : null]}>
                {rotuloDia}
              </Text>
              <View style={[styles.badge, nomeTreino ? styles.badgeFilled : styles.badgeEmpty]}>
                <Text
                  style={[styles.badgeText, nomeTreino ? styles.badgeTextFilled : styles.badgeTextEmpty]}
                  numberOfLines={1}
                >
                  {nomeTreino ? nomeTreino.substring(0, 3).toUpperCase() : '—'}
                </Text>
              </View>
              <Text style={[styles.treinoName, !nomeTreino ? styles.treinoNameEmpty : null]} numberOfLines={pendente ? 2 : 1}>
                {pendente ? t('treinos.plano.aguardandoSubstituicaoAbrev') : nomeTreino || t('treinos.plano.descansoAbrev')}
              </Text>
            </Pressable>
          );
        })}
      </View>
      )}
      {diaHoje?.aguardandoSubstituicao ? <SecondaryButton label={t('treinos.plano.substituirFichaHoje')}
        onPress={() => onSelectDia(hoje)} /> : null}
      {fichaHoje && !diaHoje?.aguardandoSubstituicao && onAbrirFichaPlanejada ? <SecondaryButton label={t('treinos.plano.abrirFichaHoje')}
        onPress={() => onAbrirFichaPlanejada(fichaHoje)} /> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 14, borderWidth: 1, borderColor: c.cardBorder },
    cardTitle: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    loader: { marginVertical: 16 },
    // Os 7 dias dividem a largura do cartão em partes iguais: sem rolagem, o
    // domingo nunca sai cortado, qualquer que seja a tela.
    row: { flexDirection: 'row', gap: 4 },
    cell: {
      alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 2,
      flex: 1, minWidth: 0,
      borderRadius: 14, borderWidth: 1.5, borderColor: c.cardBorder,
      backgroundColor: c.cardAlt,
    },
    cellHoje: { borderColor: c.accent },
    cellPressed: { opacity: 0.7 },
    dayLabel: { color: c.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
    dayLabelHoje: { color: c.accentInk },
    badge: { alignSelf: 'stretch', maxWidth: 36, marginHorizontal: 'auto', height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    badgeFilled: { backgroundColor: c.accent },
    badgeEmpty: { backgroundColor: c.background, borderWidth: 1, borderColor: c.cardBorder },
    badgeText: { fontSize: 11, fontWeight: '800' },
    badgeTextFilled: { color: c.accentText },
    badgeTextEmpty: { color: c.textSecondary },
    treinoName: { color: c.textPrimary, fontSize: 10, fontWeight: '600', alignSelf: 'stretch', textAlign: 'center' },
    treinoNameEmpty: { color: c.textSecondary },
  });
}
