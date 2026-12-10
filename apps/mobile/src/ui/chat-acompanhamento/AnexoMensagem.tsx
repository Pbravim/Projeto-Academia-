import type { MensagemAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { useEffect, useState } from 'react';
import { AppState, Image, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { chatText } from './translations';
import { type ChatClient, semAcesso } from './useConversaAcompanhamento';

type Locale = ReturnType<typeof useLocale>;

export function tamanhoLegivel(bytes: number, locale: Locale) {
  const megabytes = Math.max(0.1, bytes / 1_000_000);
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(megabytes)} MB`;
}

export function descricaoAnexo(tipo: NonNullable<MensagemAcompanhamento['anexo']>['tipo'], locale: Locale) {
  return tipo === 'application/pdf' ? chatText[locale].pdf : chatText[locale].foto;
}

interface Props {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  mensagem: MensagemAcompanhamento & { anexo: NonNullable<MensagemAcompanhamento['anexo']> };
  aoPerderAcesso: () => void;
}

/** Anexo de uma mensagem: só abre online, a partir da rota autenticada, sem cópia persistente. */
export function AnexoMensagem(props: Props) {
  const locale = useLocale();
  const { anexo } = props.mensagem;
  const styles = makeStyles(useTheme());
  const resumo = `${descricaoAnexo(anexo.tipo, locale)} · ${tamanhoLegivel(anexo.tamanho, locale)}`;
  if (!props.api.abrirAnexo || !props.api.anexosLocais) return <Text style={styles.meta}>{resumo}</Text>;
  return anexo.tipo === 'application/pdf' ? <AbrirPdf {...props} resumo={resumo} /> : <AbrirFoto {...props} resumo={resumo} />;
}

function AbrirPdf({ api, id, papel, mensagem, aoPerderAcesso, resumo }: Props & { resumo: string }) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  const [estado, setEstado] = useState<'livre' | 'abrindo' | 'falhou'>('livre');
  async function abrir() {
    setEstado('abrindo');
    try {
      const { bytes } = await api.abrirAnexo!(papel, id, mensagem.id);
      await api.anexosLocais!.compartilharPdf(id, bytes);
      setEstado('livre');
    } catch (erro) {
      setEstado('falhou');
      if (semAcesso(erro)) aoPerderAcesso();
    }
  }
  return (
    <View style={styles.anexo}>
      <Text style={styles.meta}>{resumo}</Text>
      <SecondaryButton label={estado === 'abrindo' ? text.abrindoAnexo : estado === 'falhou' ? text.repetirAnexo : text.abrirPdf}
        disabled={estado === 'abrindo'} onPress={() => { void abrir(); }} />
      {estado === 'falhou' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{text.erroAnexo}</Text> : null}
    </View>
  );
}

function AbrirFoto({ api, id, papel, mensagem, aoPerderAcesso, resumo }: Props & { resumo: string }) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  const [aberta, setAberta] = useState(false);
  const [origem, setOrigem] = useState<string>();
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!aberta) return undefined;
    let vigente = true;
    let temporario: { uri: string; apagar(): void } | undefined;
    setOrigem(undefined);
    setErro(false);
    void (async () => {
      const midia = await api.abrirAnexo!(papel, id, mensagem.id);
      if (!vigente) return;
      temporario = api.anexosLocais!.abrirTemporario(id, midia.tipo, midia.bytes);
      setOrigem(temporario.uri);
    })().catch((falha: unknown) => {
      if (!vigente) return;
      setErro(true);
      if (semAcesso(falha)) {
        setAberta(false);
        aoPerderAcesso();
      }
    });
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') setAberta(false);
    });
    return () => {
      vigente = false;
      assinatura.remove();
      temporario?.apagar();
    };
  }, [aberta, aoPerderAcesso, api, id, mensagem.id, papel, tentativa]);

  const fechar = () => { setAberta(false); setOrigem(undefined); };
  return (
    <View style={styles.anexo}>
      <Text style={styles.meta}>{resumo}</Text>
      <SecondaryButton label={text.abrirFoto} onPress={() => setAberta(true)} />
      {aberta ? (
        <Modal visible animationType="fade" onRequestClose={fechar}>
          <SafeAreaView accessibilityViewIsModal style={styles.visualizador}>
            {origem ? <Image source={{ uri: origem }} accessibilityLabel={resumo} resizeMode="contain" style={styles.foto} /> : null}
            {!origem && !erro ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.abrindoAnexo}</Text> : null}
            {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroAnexo}</Text> : null}
            {erro ? <SecondaryButton label={text.repetirAnexo} onPress={() => setTentativa((n) => n + 1)} /> : null}
            <SecondaryButton label={text.fecharFoto} onPress={fechar} />
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    visualizador: { flex: 1, padding: 16, gap: 12, justifyContent: 'center', backgroundColor: c.background },
    foto: { width: '100%', height: '75%' },
    texto: { color: c.textPrimary, fontSize: 16, textAlign: 'center' },
    anexo: { gap: 8 },
    meta: { color: c.textMeta, fontSize: 14, fontWeight: '600' },
    erro: { color: c.textPrimary, fontSize: 16 },
  });
}
