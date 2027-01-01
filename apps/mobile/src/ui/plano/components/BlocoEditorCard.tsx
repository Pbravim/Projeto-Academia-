import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DIAS_SEMANA, type DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { type ObjetivoBloco, OBJETIVOS_BLOCO, type RegraProgressao,REGRAS_PROGRESSAO } from '../../../domain/plano/entities/Plano';
import { Chevron } from '../../shared/components/Chevron';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { siglaDoTreino } from '../../treinos/presenters/siglaDoTreino';
import type { BlocoRascunho } from '../presenters/rascunhoPlano';

interface Props {
  bloco: BlocoRascunho;
  numero: number;
  primeiro: boolean;
  ultimo: boolean;
  unico: boolean;
  atual: boolean;
  nomeDoTreino: (id: string) => string | undefined;
  onNome: (nome: string) => void;
  onObjetivo: (objetivo: ObjetivoBloco) => void;
  onRegra: (regra: RegraProgressao) => void;
  onSemanas: (semanas: number | null) => void;
  onMover: (direcao: -1 | 1) => void;
  onRemover: () => void;
  onDia: (dia: DiaSemana) => void;
}

/** Um bloco do plano no editor: nome, objetivo, duração, progressão e a semana modelo. */
export function BlocoEditorCard(props: Props) {
  const { bloco, numero, primeiro, ultimo, unico, atual, nomeDoTreino } = props;
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const semanas = bloco.semanas;
  const nomesDaSemana = DIAS_SEMANA.flatMap((dia) => {
    const id = bloco.semana[dia];
    const nome = id ? nomeDoTreino(id) : undefined;
    return nome ? [nome] : [];
  });

  return (
    <View style={[styles.card, atual ? styles.cardAtual : null]} testID={`bloco-${bloco.chave}`}>
      <View style={styles.cabecalho}>
        <Text style={styles.numero}>{t('plano.editor.bloco', { n: numero })}</Text>
        <View style={styles.acoes}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('plano.editor.subir')} disabled={primeiro}
            onPress={() => props.onMover(-1)} style={[styles.icone, primeiro ? styles.apagado : null]}>
            <Text style={styles.iconeTexto}>↑</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('plano.editor.descer')} disabled={ultimo}
            onPress={() => props.onMover(1)} style={[styles.icone, ultimo ? styles.apagado : null]}>
            <Text style={styles.iconeTexto}>↓</Text>
          </Pressable>
          {unico ? null : (
            <Pressable accessibilityRole="button" accessibilityLabel={t('plano.editor.remover')}
              onPress={props.onRemover} style={[styles.icone, styles.remover]}>
              <Text style={styles.removerTexto}>✕</Text>
            </Pressable>
          )}
        </View>
      </View>

      <TextInput
        style={styles.nome}
        value={bloco.nome}
        onChangeText={props.onNome}
        placeholder={t('plano.editor.nomeBloco')}
        placeholderTextColor={c.inputPlaceholder}
        accessibilityLabel={t('plano.editor.nomeBloco')}
      />

      <Text style={styles.rotulo}>{t('plano.editor.objetivoLabel')}</Text>
      <View style={styles.chips}>
        {OBJETIVOS_BLOCO.map((objetivo) => (
          <Chip key={objetivo} ativo={bloco.objetivo === objetivo} texto={t(`plano.editor.objetivo.${objetivo}`)}
            onPress={() => props.onObjetivo(objetivo)} styles={styles} />
        ))}
      </View>

      <Text style={styles.rotulo}>{t('plano.editor.duracaoLabel')}</Text>
      <View style={styles.duracao}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('plano.editor.menosSemanas')} disabled={semanas == null || semanas <= 1}
          onPress={() => props.onSemanas((semanas ?? 1) - 1)}
          style={[styles.passo, semanas == null || semanas <= 1 ? styles.apagado : null]}>
          <Text style={styles.passoTexto}>−</Text>
        </Pressable>
        <Text style={styles.duracaoTexto}>
          {semanas == null ? t('plano.editor.semFim') : t('plano.editor.semanas', { count: semanas })}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('plano.editor.maisSemanas')}
          onPress={() => props.onSemanas(semanas == null ? 4 : semanas + 1)} style={styles.passo}>
          <Text style={styles.passoTexto}>+</Text>
        </Pressable>
        {ultimo ? (
          <Chip ativo={semanas == null} texto={t('plano.editor.semFim')}
            onPress={() => props.onSemanas(semanas == null ? 4 : null)} styles={styles} />
        ) : null}
      </View>

      <Text style={styles.rotulo}>{t('plano.editor.regraLabel')}</Text>
      <View style={styles.chips}>
        {REGRAS_PROGRESSAO.map((regra) => (
          <Chip key={regra} ativo={bloco.regra === regra} texto={t(`plano.editor.regra.${regra}`)}
            onPress={() => props.onRegra(regra)} styles={styles} />
        ))}
      </View>
      <Text style={styles.explica}>{t(`plano.editor.regraExplica.${bloco.regra}`)}</Text>

      <Text style={styles.rotulo}>{t('plano.editor.semanaModelo')}</Text>
      <View style={styles.semana}>
        {DIAS_SEMANA.map((dia) => {
          const treinoId = bloco.semana[dia];
          const nome = treinoId ? nomeDoTreino(treinoId) : undefined;
          const rotuloDia = t(`treinos.plano.dia.${dia}`);
          return (
            <Pressable key={dia} accessibilityRole="button"
              accessibilityLabel={`${rotuloDia} · ${nome ?? t('treinos.plano.descanso')}`}
              onPress={() => props.onDia(dia)}
              style={({ pressed }) => [styles.dia, nome ? styles.diaCheio : null, pressed ? styles.pressionado : null]}>
              <Text style={styles.diaRotulo}>{rotuloDia}</Text>
              {nome ? <Text style={styles.diaSigla}>{siglaDoTreino(nome, nomesDaSemana)}</Text> : null}
              <Text style={[styles.diaTreino, nome ? styles.diaTreinoCheio : null]}>{nome ?? t('treinos.plano.descanso')}</Text>
              <Chevron cor={c.textSecondary} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

type Estilos = ReturnType<typeof makeStyles>;

function Chip({ ativo, texto, onPress, styles }: { ativo: boolean; texto: string; onPress: () => void; styles: Estilos }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: ativo }} onPress={onPress}
      style={({ pressed }) => [styles.chip, ativo ? styles.chipAtivo : null, pressed ? styles.pressionado : null]}>
      <Text style={[styles.chipTexto, ativo ? styles.chipTextoAtivo : null]}>{texto}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.cardAlt, borderRadius: 16, padding: 14, gap: 8, borderWidth: 1.5, borderColor: c.cardBorder },
    cardAtual: { borderColor: c.accent },
    cabecalho: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    numero: { color: c.accentInk, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    acoes: { flexDirection: 'row', gap: 6 },
    icone: { width: 48, height: 48, borderRadius: 12, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
    iconeTexto: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    remover: { backgroundColor: c.errorBg, marginLeft: 8 },
    removerTexto: { color: c.error, fontSize: 15, fontWeight: '800' },
    apagado: { opacity: 0.35 },
    nome: {
      minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1,
      borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 15, fontWeight: '700',
    },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, minHeight: 48, justifyContent: 'center',
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    chipAtivo: { backgroundColor: c.accent, borderColor: c.accent },
    chipTexto: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
    chipTextoAtivo: { color: c.accentText },
    pressionado: { opacity: 0.7 },
    duracao: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
    passo: { width: 48, height: 48, borderRadius: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder, alignItems: 'center', justifyContent: 'center' },
    passoTexto: { color: c.textPrimary, fontSize: 18, fontWeight: '700' },
    duracaoTexto: { color: c.textPrimary, fontSize: 15, fontWeight: '800', minWidth: 96, textAlign: 'center' },
    explica: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
    // Um dia por linha, como no cartão do plano semanal: em sete colunas só cabia a sigla (#273 A7).
    semana: { gap: 6 },
    dia: {
      flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12,
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    diaCheio: { borderColor: c.accent },
    diaRotulo: { color: c.textSecondary, fontSize: 14, fontWeight: '800', minWidth: 40 },
    diaSigla: { color: c.accentInk, fontSize: 13, fontWeight: '800', minWidth: 36 },
    diaTreino: { flex: 1, minWidth: 0, color: c.textSecondary, fontSize: 15, fontWeight: '500' },
    diaTreinoCheio: { color: c.textPrimary, fontWeight: '700' },
  });
}
