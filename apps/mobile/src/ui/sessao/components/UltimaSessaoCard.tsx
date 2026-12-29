import { useContext, useMemo, useState } from 'react';
import { Modal, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';

import type { SerieParaPR } from '../../../domain/progressao/personalRecords';
import { useT } from '../../shared/i18n';
import type { AppLocale } from '../../shared/i18n/core';
import { useTheme } from '../../shared/theme';
import { VerEvolucaoExercicioContext } from '../../shared/verEvolucaoExercicio';
import { buildUltimaSessaoViewModel } from '../presenters/buildUltimaSessaoViewModel';

import { SessaoProgressaoContext } from './SessaoProgressaoContext';

interface Props {
  sessaoExercicioId: string;
  series: SerieParaPR[];
  locale: AppLocale;
  /** Exercício do catálogo e nome, para o atalho "Ver evolução"; ausentes = sem atalho. */
  exercicioId?: string;
  exercicioNome?: string;
}

/**
 * O que foi feito de fato na última sessão deste exercício, série a série, para
 * tentar ir além hoje — a prescrição do treino é meta, não o que aconteceu.
 */
export function UltimaSessaoCard({ sessaoExercicioId, series, locale, exercicioId, exercicioNome }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [anterioresAbertas, setAnterioresAbertas] = useState(false);
  const [evolucaoAberta, setEvolucaoAberta] = useState(false);
  const renderEvolucao = useContext(VerEvolucaoExercicioContext);
  const historico = useContext(SessaoProgressaoContext)?.get(sessaoExercicioId);
  const ultima = useMemo(
    () => (historico ? buildUltimaSessaoViewModel(series, historico, locale) : null),
    [series, historico, locale],
  );

  if (!ultima) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('progressao.ultimaSessao', { data: ultima.data })}</Text>
      <View style={styles.series}>
        {ultima.series.map((serie) => (
          <View key={serie.ordem} style={[styles.serie, serie.estado === 'proxima' ? styles.serieProxima : null]}>
            <Text style={styles.serieOrdem}>{serie.ordem}</Text>
            <Text style={[styles.serieTexto, serie.estado === 'feita' ? styles.serieFeita : null]}>{serie.texto}</Text>
            {serie.estado === 'proxima' ? <Text style={styles.superar}>{t('progressao.superar')}</Text> : null}
          </View>
        ))}
      </View>
      {ultima.anteriores.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAnterioresAbertas((aberto) => !aberto)}
          hitSlop={8}
          style={({ pressed }) => (pressed ? styles.pressionado : null)}
        >
          <Text style={styles.link}>
            {t(anterioresAbertas ? 'progressao.ocultarAnteriores' : 'progressao.verAnteriores')}
          </Text>
        </Pressable>
      ) : null}
      {anterioresAbertas ? ultima.anteriores.map((sessao) => (
        <Text key={sessao.data + sessao.resumo} style={styles.anterior}>
          <Text style={styles.anteriorData}>{sessao.data}</Text>{`  ${sessao.resumo}`}
        </Text>
      )) : null}
      {renderEvolucao && exercicioId && exercicioNome ? (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => setEvolucaoAberta(true)}
            hitSlop={8}
            style={({ pressed }) => (pressed ? styles.pressionado : null)}
          >
            <Text style={styles.link}>{t('progressao.verEvolucao')}</Text>
          </Pressable>
          {/* Por cima do treino: fechar volta exatamente para onde a pessoa estava. */}
          <Modal visible={evolucaoAberta} animationType="slide" onRequestClose={() => setEvolucaoAberta(false)}>
            {/* O Modal cobre a barra de status: sem este recuo o "Voltar" ficava debaixo dela, sem responder ao toque. */}
            <View style={[styles.evolucao, { paddingTop: StatusBar?.currentHeight ?? 0 }]}>
              {evolucaoAberta ? renderEvolucao(exercicioId, exercicioNome, () => setEvolucaoAberta(false)) : null}
            </View>
          </Modal>
        </>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.cardAlt, borderRadius: 12, padding: 12, gap: 8 },
    title: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
    series: { gap: 4 },
    serie: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8 },
    serieProxima: { backgroundColor: c.card, borderWidth: 1, borderColor: c.accent },
    serieOrdem: { color: c.textSecondary, fontSize: 13, fontWeight: '700', minWidth: 14, fontVariant: ['tabular-nums'] },
    serieTexto: { flex: 1, color: c.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
    serieFeita: { color: c.textSecondary, fontWeight: '500' },
    superar: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
    link: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    pressionado: { opacity: 0.6 },
    evolucao: { flex: 1, backgroundColor: c.background },
    anterior: { color: c.textPrimary, fontSize: 13, fontVariant: ['tabular-nums'] },
    anteriorData: { color: c.textSecondary, fontWeight: '700' },
  });
}
