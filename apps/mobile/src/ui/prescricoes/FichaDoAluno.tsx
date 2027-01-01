import type { ExercicioDePrescricao } from '@academia/contracts';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { gruposDaFicha } from '../../application/prescricoes/gruposDaFicha';
import type { DetalheLocalDaFicha } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { exerciseNameLabel } from '../exercises/exerciseNameLabel';
import { Chevron } from '../shared/components/Chevron';
import { ContentCard } from '../shared/components/ContentCard';
import { HeroCard } from '../shared/components/HeroCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { envioDaFicha, type FichaRecebida, periodoDaFicha, resumoDaFicha, seloDaFicha, usoDaFicha } from './fichaRecebida';
import { ResumoRecomendacao, usePrescricaoUi } from './PrescricaoUi';

/** A ficha na lista do aluno: o que é, para quando, o que treina e de quem veio. */
export function CartaoDaFicha({ ficha, local, naoLida, onPress }: {
  ficha: FichaRecebida; local?: DetalheLocalDaFicha; naoLida: boolean; onPress: () => void;
}) {
  const { texto, tema } = usePrescricaoUi();
  const locale = useLocale();
  const styles = makeStyles(tema);
  const selo = seloDaFicha(ficha, naoLida, texto);
  const periodo = periodoDaFicha(ficha, locale, texto);
  const resumo = resumoDaFicha(ficha, local?.grupos ?? [], locale, texto);
  const envio = envioDaFicha(ficha, locale, texto);
  const uso = usoDaFicha(local, locale, texto);
  const nome = [ficha.nome, ficha.autor.nome].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[ficha.nome, selo, ficha.objetivo, periodo, resumo, envio, uso].filter(Boolean).join('. ')}
      onPress={onPress} style={({ pressed }) => [styles.cartao, pressed ? styles.pressionado : null]}>
      <View style={styles.textos}>
        {/* O nome do botão, fora da tela: o personal já aparece na linha do envio. */}
        <Text style={styles.oculto}>{nome}</Text>
        {selo ? <Text style={styles.selo}>{selo}</Text> : null}
        <Text style={styles.nome}>{ficha.nome}</Text>
        {ficha.objetivo ? <Text numberOfLines={2} style={styles.objetivo}>{ficha.objetivo}</Text> : null}
        {periodo ? <Text style={styles.objetivo}>{periodo}</Text> : null}
        <Text style={styles.apoio}>{resumo}</Text>
        <Text style={styles.apoio}>{envio}</Text>
        {uso ? <Text style={styles.apoio}>{uso}</Text> : null}
      </View>
      <Chevron cor={tema.textSecondary} />
    </Pressable>
  );
}

export function CabecalhoDaFicha({ ficha, local }: { ficha: FichaRecebida; local?: DetalheLocalDaFicha }) {
  const { texto, tema } = usePrescricaoUi();
  const locale = useLocale();
  const styles = makeStyles(tema);
  const periodo = periodoDaFicha(ficha, locale, texto);
  return (
    <HeroCard eyebrow={texto.fichaDoPersonal} title={ficha.nome}>
      {ficha.objetivo ? (
        <View>
          <Text style={styles.heroRotulo}>{texto.paraQueServe}</Text>
          <Text style={styles.heroTexto}>{ficha.objetivo}</Text>
        </View>
      ) : null}
      {periodo ? <Text style={styles.heroTexto}>{periodo}</Text> : null}
      <Text style={styles.heroTexto}>{resumoDaFicha(ficha, local?.grupos ?? [], locale, texto)}</Text>
      <Text style={styles.heroApoio}>{envioDaFicha(ficha, locale, texto)}</Text>
      <Text style={styles.heroApoio}>{`${texto.versao} ${ficha.versao}`}</Text>
    </HeroCard>
  );
}

/** Os exercícios da ficha, um item para cada, na ordem do treino. */
export function ItensDaFicha({ ficha, abrirMidia }: { ficha: FichaRecebida; abrirMidia?: (item: ExercicioDePrescricao) => void }) {
  const { texto, tema, estilos } = usePrescricaoUi();
  const styles = makeStyles(tema);
  const grupos = gruposDaFicha(ficha.exercicios);
  return (
    <ContentCard gap={0}>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.selecionados}</Text>
      {ficha.exercicios.map((item, indice) => (
        <View key={item.id} style={[styles.item, indice ? styles.divisao : null]}>
          <Text style={styles.ordem}>{indice + 1}</Text>
          <View style={styles.textos}>
            <Text style={styles.exercicio}>{exerciseNameLabel(item.nome)}</Text>
            {item.proprio ? <Text style={styles.apoio}>{texto.exercicioProprio}</Text> : null}
            <ResumoRecomendacao recomendacao={item.recomendacao} sequencia={grupos[indice]} style={styles.apoio} />
            {item.instrucoes ? <Text style={styles.objetivo}>{item.instrucoes}</Text> : null}
            {item.temMidia && abrirMidia
              ? <SecondaryButton label={`${texto.abrirMidia} · ${item.nome}`} onPress={() => abrirMidia(item)} /> : null}
          </View>
        </View>
      ))}
    </ContentCard>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    cartao: {
      flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18,
      borderRadius: 20, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    pressionado: { opacity: c.pressedOpacity },
    textos: { flex: 1, minWidth: 0, gap: 4 },
    oculto: { position: 'absolute', width: 1, height: 1, opacity: 0 },
    selo: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
    nome: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    objetivo: { color: c.textPrimary, fontSize: 14, lineHeight: 20 },
    apoio: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    heroRotulo: { color: c.heroDescription, fontSize: 12, fontWeight: '700' },
    heroTexto: { color: c.heroText, fontSize: 15, lineHeight: 21 },
    heroApoio: { color: c.heroDescription, fontSize: 13 },
    item: { flexDirection: 'row', gap: 12, paddingVertical: 14 },
    divisao: { borderTopWidth: 1, borderTopColor: c.cardBorder },
    ordem: { minWidth: 20, color: c.textSecondary, fontSize: 15, lineHeight: 22, fontWeight: '700' },
    exercicio: { color: c.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  });
}
