import type { PrescricaoRecebida } from '@academia/contracts';
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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
    <Modal animationType="none" onRequestClose={onClose}>
      <SafeAreaView style={estilos.tela}>
        <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={estilos.titulo}>{titulo}</Text>
          <SecondaryButton label={texto.fechar} onPress={onClose} />
          {children}
        </ScrollView>
      </SafeAreaView>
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

export function FalhaPrescricao({ repetir }: { repetir: () => void }) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="alert" style={estilos.erro}>{texto.erro}</Text>
      <SecondaryButton label={texto.tentar} onPress={repetir} />
    </View>
  );
}

export function ResumoFicha({ ficha }: { ficha: PrescricaoRecebida }) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{ficha.nome}</Text>
      <Text style={estilos.texto}>{texto.autor} · {ficha.autor.nome}</Text>
      <Text style={estilos.texto}>{texto.aluno} · {ficha.aluno.nome}</Text>
      <Text style={estilos.texto}>{texto.versao} {ficha.versao}</Text>
      {ficha.exercicios.map(({ id, nome }) => <Text key={id} style={estilos.texto}>{nome}</Text>)}
    </View>
  );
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
