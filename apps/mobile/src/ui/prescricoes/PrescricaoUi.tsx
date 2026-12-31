import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { prescricaoText } from './prescricaoText';

export function usePrescricaoUi() {
  const texto = prescricaoText[useLocale()];
  const tema = useTheme();
  return { texto, tema, estilos: makeStyles(tema) };
}

export function PrescricaoModal({ titulo, onClose, children }: {
  titulo: string; onClose: () => void; children: ReactNode;
}) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <Modal animationType="none" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={estilos.tela}>
        <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={estilos.titulo}>{titulo}</Text>
          <SecondaryButton label={texto.fechar} onPress={onClose} />
          {children}
        </ScrollView>
      </View>
    </Modal>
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
    <View style={estilos.grupo}>
      <Text accessibilityRole="alert" style={estilos.erro}>{mensagem ?? texto.erro}</Text>
      <SecondaryButton label={texto.tentar} onPress={repetir} />
    </View>
  );
}

export function ResumoFicha({ ficha, abrirMidia }: { ficha: PrescricaoRecebida; abrirMidia?: (item: ExercicioDePrescricao) => void }) {
  const { texto, estilos } = usePrescricaoUi();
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
            emSequencia={emSequencia(ficha.exercicios, indice)} />
        </View>
      ))}
    </View>
  );
}

/** O exercício faz parte de um bi-set, tri-set ou circuito: tem um vizinho na ficha com o mesmo grupo. */
export function emSequencia(exercicios: readonly ExercicioDePrescricao[], indice: number): boolean {
  const grupo = exercicios[indice]?.recomendacao?.grupo;
  return grupo !== undefined && (exercicios[indice - 1]?.recomendacao?.grupo === grupo || exercicios[indice + 1]?.recomendacao?.grupo === grupo);
}

const ROTULO_DO_METODO = { drop_set: 'metodoDropSet', piramide: 'metodoPiramide', rest_pause: 'metodoRestPause' } as const;

function ResumoRecomendacao({ recomendacao, emSequencia: junto = false }: {
  recomendacao?: ExercicioDePrescricao['recomendacao']; emSequencia?: boolean;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const repeticoes = recomendacao?.repeticoes === undefined ? ''
    : recomendacao.repeticoesMax === undefined ? `${recomendacao.repeticoes}` : `${recomendacao.repeticoes}–${recomendacao.repeticoesMax}`;
  return recomendacao ? <Text style={estilos.texto}>{[
    junto ? texto.emSequencia : '',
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
