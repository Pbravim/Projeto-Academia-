import type { MensagemAcompanhamento } from '@academia/contracts';
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { useAreaSegura } from '../shared/areaSegura';
import { FaixaDaBarraDoSistema } from '../shared/components/FaixaDaBarraDoSistema';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { chatText } from './translations';

interface Props {
  /** O app saiu do primeiro plano: o painel também traz o texto da mensagem. */
  coberta: boolean;
  mensagem: MensagemAcompanhamento;
  removivel: boolean;
  /** Mostra só a confirmação de remoção. */
  confirmando: boolean;
  pedirConfirmacao: () => void;
  confirmar: () => void;
  fechar: () => void;
}

/** A folha do sistema tem "Copiar"; o app não inclui um pacote de área de transferência. */
export function compartilharTexto({ texto }: MensagemAcompanhamento) {
  void Share.share({ message: texto }).catch(() => undefined);
}

/** Painel de baixo com as ações de uma mensagem e a confirmação de remoção. */
export function AcoesDaMensagem({ coberta, mensagem, removivel, confirmando, pedirConfirmacao, confirmar, fechar }: Props) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  const { bottom } = useAreaSegura();
  const copiar = () => {
    fechar();
    compartilharTexto(mensagem);
  };
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={fechar}>
      <View style={styles.tela}>
        <Pressable accessibilityLabel={text.fecharAcoes} accessibilityRole="button" onPress={fechar} style={styles.fundo} />
        <View accessibilityViewIsModal style={[styles.painel, { paddingBottom: bottom + 20 }]}>
          {confirmando ? (
            <>
              <Text accessibilityRole="header" style={styles.titulo}>{text.confirmarRemocao}</Text>
              <Pressable accessibilityRole="button" onPress={confirmar} style={({ pressed }) => [styles.perigo, pressed ? styles.pressionado : null]}>
                <Text style={styles.perigoTexto}>{text.confirmar}</Text>
              </Pressable>
              <SecondaryButton label={text.cancelar} onPress={fechar} />
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={styles.titulo}>{text.acoes}</Text>
              {mensagem.anexo ? null : (
                <>
                  <ScrollView style={styles.previa}><Text selectable style={styles.texto}>{mensagem.texto}</Text></ScrollView>
                  <SecondaryButton label={text.copiar} onPress={copiar} />
                </>
              )}
              {removivel ? (
                <Pressable accessibilityRole="button" onPress={pedirConfirmacao} style={({ pressed }) => [styles.perigo, pressed ? styles.pressionado : null]}>
                  <Text style={styles.perigoTexto}>{text.remover}</Text>
                </Pressable>
              ) : null}
              <SecondaryButton label={text.fecharAcoes} onPress={fechar} />
            </>
          )}
          <FaixaDaBarraDoSistema sobreposta />
        </View>
        {coberta ? <View style={styles.cobertura} /> : null}
      </View>
    </Modal>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, justifyContent: 'flex-end' },
    cobertura: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.background },
    fundo: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.overlay },
    painel: {
      gap: 12, padding: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    titulo: { color: c.textPrimary, fontSize: 18, fontWeight: '800' },
    previa: { maxHeight: 200, flexGrow: 0, padding: 12, borderRadius: 14, backgroundColor: c.cardAlt },
    texto: { color: c.textPrimary, fontSize: 16, lineHeight: 22 },
    // O mesmo contorno vermelho de "Cancelar sessão": ação destrutiva, sem competir com a principal.
    perigo: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1.5, borderColor: c.error },
    perigoTexto: { color: c.error, fontSize: 14, fontWeight: '700' },
    pressionado: { opacity: c.pressedOpacity },
  });
}
