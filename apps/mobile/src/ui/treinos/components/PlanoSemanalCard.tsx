import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { DIAS_SEMANA, diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { DiasConectados, PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { Chevron } from '../../shared/components/Chevron';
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
  /** "Semana 2 de 4 · Acumulação"; ausente para quem treina sem periodizar. */
  resumoCiclo?: string | null;
  /** Abre o editor do plano em blocos; sem ele o cartão fica como sempre foi. */
  onEditarPlano?: () => void;
}

export function PlanoSemanalCard({ plano, diasConectados, treinos, isLoading, onSelectDia, onAbrirFichaPlanejada, resumoCiclo, onEditarPlano }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const hoje = diaSemanaHoje();
  const diaHoje = diasConectados?.[hoje];
  const fichaHoje = diaHoje?.prescricaoId;
  const treinoMap = useMemo(() => new Map(treinos.map((tr) => [tr.id, tr])), [treinos]);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerTextos}>
          <Text style={styles.cardTitle}>{t('treinos.plano.title')}</Text>
          {resumoCiclo ? <Text style={styles.ciclo}>{resumoCiclo}</Text> : null}
        </View>
        {onEditarPlano ? (
          <Pressable testID="editar-plano" accessibilityRole="button" onPress={onEditarPlano} hitSlop={8}
            style={({ pressed }) => [styles.editar, pressed ? styles.cellPressed : null]}>
            <Text style={styles.editarText}>{t(resumoCiclo ? 'plano.ciclo.editar' : 'plano.ciclo.periodizar')}</Text>
          </Pressable>
        ) : null}
      </View>
      {isLoading ? (
        <ActivityIndicator size="small" color={c.accent} style={styles.loader} />
      ) : (
      <View style={styles.dias}>
        {DIAS_SEMANA.map((dia) => {
          const treinoId = plano[dia];
          const conectado = diasConectados?.[dia];
          const nomeTreinoLocal = treinoId ? treinoMap.get(treinoId)?.name : undefined;
          const pendente = Boolean(conectado?.aguardandoSubstituicao);
          const nomeTreino = pendente ? null : conectado ? conectado.nome : nomeTreinoLocal;
          const rotuloDia = t(`treinos.plano.dia.${dia}`);
          // Descanso só quando veio prescrito (dia conectado sem ficha); o plano local não distingue descanso de dia vazio.
          const semTreino = !pendente && !nomeTreino && !conectado;
          const rotuloTreino = pendente ? t('treinos.plano.aguardandoSubstituicao') : nomeTreino || t('treinos.plano.descanso');
          const isHoje = dia === hoje;

          return (
            <Pressable
              key={dia}
              accessibilityRole="button"
              accessibilityLabel={`${rotuloDia} · ${semTreino ? t('treinos.plano.semTreino') : rotuloTreino}`}
              accessibilityHint={isHoje ? t('treinos.plano.hoje') : undefined}
              onPress={() => onSelectDia(dia)}
              style={({ pressed }) => [
                styles.cell,
                isHoje ? styles.cellHoje : null,
                pressed ? styles.cellPressed : null,
              ]}
            >
              <View style={styles.dia}>
                <Text style={[styles.dayLabel, isHoje ? styles.dayLabelHoje : null]}>{rotuloDia}</Text>
                {isHoje ? <Text style={styles.hoje}>{t('treinos.plano.hoje')}</Text> : null}
              </View>
              <Text style={[styles.treinoName, !nomeTreino ? styles.treinoNameEmpty : null]} numberOfLines={2}>
                {semTreino ? '–' : rotuloTreino}
              </Text>
              <Chevron cor={c.textSecondary} />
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
    header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    headerTextos: { flex: 1, gap: 2 },
    cardTitle: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    ciclo: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    editar: { minHeight: 44, justifyContent: 'center' },
    editarText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    loader: { marginVertical: 16 },
    // Um dia por linha: o nome do treino cabe inteiro em tela estreita e com a fonte do sistema grande.
    dias: { gap: 6 },
    cell: {
      flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14,
      borderRadius: 14, borderWidth: 1.5, borderColor: c.cardBorder, backgroundColor: c.cardAlt,
    },
    cellHoje: { borderColor: c.accent },
    cellPressed: { opacity: 0.7 },
    dia: { minWidth: 44, flexShrink: 0 },
    dayLabel: { color: c.textSecondary, fontSize: 14, fontWeight: '800', letterSpacing: 0.5 },
    dayLabelHoje: { color: c.accentInk },
    hoje: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
    treinoName: { flex: 1, minWidth: 0, color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    treinoNameEmpty: { color: c.textSecondary, fontWeight: '500' },
  });
}
