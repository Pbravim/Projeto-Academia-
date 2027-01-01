import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import { gruposDaFicha } from '../../application/prescricoes/gruposDaFicha';
import { useAreaSegura } from '../shared/areaSegura';
import { AreaComTecladoSoAndroid } from '../shared/components/AreaComTecladoSoAndroid';
import { Chevron } from '../shared/components/Chevron';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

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
  const { texto, tema, estilos } = usePrescricaoUi();
  const { top, bottom } = useAreaSegura();
  return (
    <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onVoltar ?? onClose}>
      <AreaComTecladoSoAndroid style={estilos.tela}>
        <View style={[estilos.cabecalho, { paddingTop: top + 6 }]}>
          <Pressable accessibilityRole="button" onPress={onVoltar ?? onClose}
            style={({ pressed }) => [estilos.voltar, pressed ? estilos.pressionado : null]}>
            <Chevron cor={tema.heroSubtext} direcao="esquerda" />
            <Text style={estilos.voltarTexto}>{texto[topo]}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={estilos.cabecalhoTitulo}>{titulo}</Text>
        </View>
        <ScrollView style={estilos.tela} contentContainerStyle={[estilos.conteudo, { paddingBottom: bottom + 32 }]}
          keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          {children}
        </ScrollView>
      </AreaComTecladoSoAndroid>
    </Modal>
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

/** Item de lista que abre um detalhe. */
export function LinhaPrescricao({ rotulo, aviso, onPress }: { rotulo: string; aviso?: string; onPress: () => void }) {
  const { tema, estilos } = usePrescricaoUi();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [estilos.linha, pressed ? estilos.pressionado : null]}>
      <View style={estilos.linhaTextos}>
        <Text style={estilos.linhaTitulo}>{rotulo}</Text>
        {aviso ? <Text style={estilos.aviso}>{aviso}</Text> : null}
      </View>
      <Chevron cor={tema.textSecondary} />
    </Pressable>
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

export function ResumoFicha({ ficha, abrirMidia }: { ficha: PrescricaoRecebida; abrirMidia?: (item: ExercicioDePrescricao) => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const grupos = gruposDaFicha(ficha.exercicios);
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{ficha.nome}</Text>
      <Text style={estilos.texto}>{texto.autor} · {ficha.autor.nome}</Text>
      <Text style={estilos.texto}>{texto.aluno} · {ficha.aluno.nome}</Text>
      <Text style={estilos.texto}>{texto.versao} {ficha.versao}</Text>
      {ficha.exercicios.map((item, indice) => (
        <View key={item.id} style={estilos.grupo}>
          <Text style={estilos.texto}>{item.nome}{item.proprio ? ` · ${texto.exercicioProprio}` : ''}</Text>
          {item.instrucoes ? <Text style={estilos.texto}>{item.instrucoes}</Text> : null}
          {item.temMidia && abrirMidia ? <SecondaryButton label={`${texto.abrirMidia} · ${item.nome}`}
            onPress={() => abrirMidia(item)} /> : null}
          <ResumoRecomendacao recomendacao={item.recomendacao}
            sequencia={grupos[indice]} />
        </View>
      ))}
    </View>
  );
}

const ROTULO_DO_METODO = { drop_set: 'metodoDropSet', piramide: 'metodoPiramide', rest_pause: 'metodoRestPause' } as const;

/** `sequencia`: número do bi-set, tri-set ou circuito na ficha; aparece como letra (Sequência A, B…). */
function ResumoRecomendacao({ recomendacao, sequencia }: {
  recomendacao?: ExercicioDePrescricao['recomendacao']; sequencia?: number;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const repeticoes = recomendacao?.repeticoes === undefined ? ''
    : recomendacao.repeticoesMax === undefined ? `${recomendacao.repeticoes}` : `${recomendacao.repeticoes}–${recomendacao.repeticoesMax}`;
  return recomendacao ? <Text style={estilos.texto}>{[
    sequencia === undefined ? '' : `${texto.emSequencia} ${String.fromCharCode(64 + sequencia)}`,
    recomendacao.metodo ? texto[ROTULO_DO_METODO[recomendacao.metodo]] : '',
    recomendacao.series === undefined ? '' : `${texto.series} · ${recomendacao.series}`,
    repeticoes ? `${texto.repeticoes} · ${repeticoes}` : '',
    recomendacao.cargaKg === undefined ? '' : `${recomendacao.cargaKg} kg`,
    recomendacao.duracaoSegundos === undefined ? '' : `${texto.duracao} · ${recomendacao.duracaoSegundos}`,
    recomendacao.descansoSegundos === undefined ? '' : `${texto.descanso} · ${recomendacao.descansoSegundos}`,
  ].filter(Boolean).join(' · ')}</Text> : null;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { padding: 20, gap: 16 },
    // O mesmo topo escuro do app: os ícones claros da barra de status continuam legíveis.
    cabecalho: { backgroundColor: c.tabBar, paddingHorizontal: 20, paddingBottom: 14 },
    cabecalhoTitulo: { color: c.tabBarText, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
    voltar: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, minWidth: 48, paddingHorizontal: 4 },
    voltarTexto: { color: c.heroSubtext, fontSize: 15, fontWeight: '700' },
    pressionado: { opacity: c.pressedOpacity },
    entrada: { borderTopWidth: 1, borderTopColor: c.cardBorder, paddingTop: 4, paddingBottom: 8 },
    entradaToque: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    linha: {
      minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16,
      borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    linhaTextos: { flex: 1, minWidth: 0, gap: 4 },
    linhaTitulo: { color: c.textPrimary, fontSize: 16, fontWeight: '700', flexShrink: 1 },
    aviso: { color: c.accentInk, fontSize: 14, fontWeight: '700' },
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
