import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, type StyleProp, StyleSheet, Text, TextInput, type TextInputProps, type TextStyle, View,
} from 'react-native';

import { gruposDaFicha } from '../../application/prescricoes/gruposDaFicha';
import { semSeriesNemRepeticoes } from '../../application/prescricoes/semSeriesNemRepeticoes';
import { exerciseNameLabel } from '../exercises/exerciseNameLabel';
import { Chevron } from '../shared/components/Chevron';
import { ContentCard } from '../shared/components/ContentCard';
import { JanelaDoApp } from '../shared/components/JanelaDoApp';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { periodoDaFicha } from './fichaRecebida';
import { prescricaoText } from './prescricaoText';

export function usePrescricaoUi() {
  const texto = prescricaoText[useLocale()];
  const tema = useTheme();
  return { texto, tema, estilos: makeStyles(tema) };
}

export function PrescricaoModal({ titulo, onClose, onVoltar, topo = 'fechar', children }: {
  titulo: string; onClose: () => void; children: ReactNode;
  /** Dentro de um detalhe, o botão do topo e o voltar do Android saem dele em vez de fechar a janela. */
  onVoltar?: () => void;
  /** Nome do botão do topo. "Voltar" só onde a janela não tem outro "Voltar" dentro dela. */
  topo?: 'voltar' | 'fechar';
}) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <JanelaDoApp titulo={titulo} voltar={texto[topo]} onVoltar={onVoltar ?? onClose}>
      <ScrollView style={estilos.tela} contentContainerStyle={[estilos.conteudo, estilos.fimDoConteudo]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {children}
      </ScrollView>
    </JanelaDoApp>
  );
}

/** Entrada para uma tela do personal: nome, o que há nela e a seta. A descrição também abre, sem ser lida duas vezes. */
export function EntradaDoPersonal({ rotulo, descricao, onPress }: { rotulo: string; descricao: string; onPress: () => void }) {
  const { tema, estilos } = usePrescricaoUi();
  return (
    <View style={estilos.entrada}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${rotulo}. ${descricao}`} onPress={onPress}
        style={({ pressed }) => [estilos.entradaToque, pressed ? estilos.pressionado : null]}>
        <Text style={estilos.linhaTitulo}>{rotulo}</Text>
        <Chevron cor={tema.textSecondary} />
      </Pressable>
      <Text onPress={onPress} accessibilityElementsHidden importantForAccessibility="no" style={estilos.ajuda}>{descricao}</Text>
    </View>
  );
}

export function VazioPrescricao({ titulo, dica }: { titulo: string; dica: string }) {
  const { estilos } = usePrescricaoUi();
  return (
    <View style={estilos.vazio}>
      <Text style={[estilos.titulo, estilos.centro]}>{titulo}</Text>
      <Text style={[estilos.ajuda, estilos.centro]}>{dica}</Text>
    </View>
  );
}

export function CampoPrescricao({ label, ...props }: TextInputProps & { label: string }) {
  const { estilos } = usePrescricaoUi();
  return (
    <View style={estilos.grupo}>
      <Text style={estilos.texto}>{label}</Text>
      <TextInput accessibilityLabel={label} style={estilos.input} {...props} />
    </View>
  );
}

export function CarregandoPrescricao() {
  const { texto, tema, estilos } = usePrescricaoUi();
  return (
    <View style={estilos.grupo}>
      <ActivityIndicator color={tema.accentInk} />
      <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.carregar}</Text>
    </View>
  );
}

export function FalhaPrescricao({ repetir, mensagem }: { repetir: () => void; mensagem?: string }) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <View style={estilos.falha}>
      <Text accessibilityRole="alert" style={estilos.erro}>{mensagem ?? texto.erro}</Text>
      <SecondaryButton label={texto.tentar} onPress={repetir} />
    </View>
  );
}

export function ResumoFicha({ ficha, abrirMidia, paraAluno = false }: {
  ficha: PrescricaoRecebida; abrirMidia?: (item: ExercicioDePrescricao) => void;
  /** Na tela do próprio aluno o nome dele não aparece. */
  paraAluno?: boolean;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const grupos = gruposDaFicha(ficha.exercicios);
  const periodo = periodoDaFicha(ficha, useLocale(), texto);
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{ficha.nome}</Text>
      <Text style={estilos.texto}>{texto.autor} · {ficha.autor.nome}</Text>
      {paraAluno ? null : <Text style={estilos.texto}>{texto.aluno} · {ficha.aluno.nome}</Text>}
      <Text style={estilos.texto}>{texto.versao} {ficha.versao}</Text>
      {ficha.objetivo ? <Text style={estilos.texto}>{`${texto.paraQueServe} · ${ficha.objetivo}`}</Text> : null}
      {periodo ? <Text style={estilos.texto}>{periodo}</Text> : null}
      {ficha.exercicios.map((item, indice) => (
        <View key={item.id} style={estilos.grupo}>
          <Text style={estilos.texto}>{exerciseNameLabel(item.nome)}{item.proprio ? ` · ${texto.exercicioProprio}` : ''}</Text>
          {item.instrucoes ? <Text style={estilos.texto}>{item.instrucoes}</Text> : null}
          {item.temMidia && abrirMidia ? <SecondaryButton label={`${texto.abrirMidia} · ${item.nome}`}
            onPress={() => abrirMidia(item)} /> : null}
          <ResumoRecomendacao recomendacao={item.recomendacao} avisarFalta={paraAluno}
            sequencia={grupos[indice]} />
        </View>
      ))}
    </View>
  );
}

/** Antes de publicar: quem vai sem séries, repetições e duração. Não bloqueia. */
export function AvisoSemSeries({ exercicios, voltar, publicarAssimMesmo, rotuloVoltar }: {
  exercicios: Pick<ExercicioDePrescricao, 'id' | 'nome'>[]; voltar: () => void; publicarAssimMesmo: () => void;
  /** Onde não há campo para preencher, o botão só volta. */
  rotuloVoltar?: string;
}) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <ContentCard>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={estilos.titulo}>{texto.faltaNoEnvioTitulo}</Text>
      <Text style={estilos.ajuda}>{texto.faltaNoEnvioDica}</Text>
      {exercicios.map(({ id, nome }) => <Text key={id} style={estilos.texto}>{exerciseNameLabel(nome)}</Text>)}
      <PrimaryButton label={rotuloVoltar ?? texto.voltarEPreencher} onPress={voltar} />
      <SecondaryButton label={texto.publicarAssimMesmo} onPress={publicarAssimMesmo} />
    </ContentCard>
  );
}

const ROTULO_DO_METODO = { drop_set: 'metodoDropSet', piramide: 'metodoPiramide', rest_pause: 'metodoRestPause' } as const;

/** `sequencia`: número do bi-set, tri-set ou circuito na ficha; aparece como letra (Sequência A, B…). */
export function ResumoRecomendacao({ recomendacao, sequencia, style, avisarFalta = false }: {
  recomendacao?: ExercicioDePrescricao['recomendacao']; sequencia?: number; style?: StyleProp<TextStyle>;
  /** Só na visão do aluno: diz que séries e repetições não vieram, em tom secundário. */
  avisarFalta?: boolean;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const repeticoes = recomendacao?.repeticoes === undefined ? ''
    : recomendacao.repeticoesMax === undefined ? `${recomendacao.repeticoes}` : `${recomendacao.repeticoes}–${recomendacao.repeticoesMax}`;
  return (
    <>
      {recomendacao ? <Text style={style ?? estilos.texto}>{[
        sequencia === undefined ? '' : `${texto.emSequencia} ${String.fromCharCode(64 + sequencia)}`,
        recomendacao.metodo ? texto[ROTULO_DO_METODO[recomendacao.metodo]] : '',
        recomendacao.series === undefined ? '' : `${texto.series} · ${recomendacao.series}`,
        repeticoes ? `${texto.repeticoes} · ${repeticoes}` : '',
        recomendacao.cargaKg === undefined ? '' : `${formatNumber(recomendacao.cargaKg, locale)} kg`,
        recomendacao.duracaoSegundos === undefined ? '' : `${texto.duracao} · ${recomendacao.duracaoSegundos}`,
        recomendacao.descansoSegundos === undefined ? '' : `${texto.descanso} · ${recomendacao.descansoSegundos}`,
      ].filter(Boolean).join(' · ')}</Text> : null}
      {avisarFalta && semSeriesNemRepeticoes(recomendacao)
        ? <Text style={style ?? estilos.ajuda}>{texto.semSeriesNemRepeticoes}</Text> : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { padding: 20, gap: 16 },
    fimDoConteudo: { paddingBottom: 32 },
    pressionado: { opacity: c.pressedOpacity },
    entrada: { borderTopWidth: 1, borderTopColor: c.cardBorder, paddingTop: 4, paddingBottom: 8 },
    entradaToque: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    linhaTitulo: { color: c.textPrimary, fontSize: 16, fontWeight: '700', flexShrink: 1 },
    ajuda: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    vazio: { gap: 8, padding: 28, borderRadius: 24, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    centro: { textAlign: 'center' },
    falha: { gap: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    titulo: { color: c.textPrimary, fontSize: 18, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 16 },
    erro: { color: c.error, fontSize: 16 },
    grupo: { gap: 8 },
    input: {
      minHeight: 48, fontSize: 16, paddingHorizontal: 12, color: c.inputText,
      backgroundColor: c.inputBg, borderColor: c.inputBorder, borderWidth: 1, borderRadius: 10,
    },
  });
}
