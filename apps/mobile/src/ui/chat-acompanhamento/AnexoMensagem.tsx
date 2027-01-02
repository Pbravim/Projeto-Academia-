import type { MensagemAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, AppState, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FaixaDaBarraDoSistema } from '../shared/components/FaixaDaBarraDoSistema';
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
  /** Está na bolha de quem usa o app: as cores acompanham a bolha. */
  propria?: boolean;
  /** Toque longo e ações de acessibilidade da mensagem. */
  acoes?: AcoesDoAnexo;
}
export interface AcoesDoAnexo {
  onLongPress: () => void;
  accessibilityActions: AccessibilityActionInfo[];
  onAccessibilityAction: (evento: AccessibilityActionEvent) => void;
}

/** Anexo de uma mensagem: só abre online, a partir da rota autenticada, sem cópia persistente. */
export function AnexoMensagem(props: Props) {
  const locale = useLocale();
  const { anexo } = props.mensagem;
  const styles = makeStyles(useTheme());
  const resumo = `${descricaoAnexo(anexo.tipo, locale)} · ${tamanhoLegivel(anexo.tamanho, locale)}`;
  if (!props.api.abrirAnexo || !props.api.anexosLocais) return <Text style={[styles.resumo, props.propria ? styles.erroNaPropria : null]}>{resumo}</Text>;
  return anexo.tipo === 'application/pdf' ? <AbrirPdf {...props} resumo={resumo} /> : <AbrirFoto {...props} resumo={resumo} />;
}

/** O anexo na bolha: ícone do tipo, tamanho e o que o toque faz. */
function LinhaDoAnexo({ icone, resumo, acao, propria, acoes, disabled, onPress }: {
  icone: 'image-outline' | 'document-text-outline'; resumo: string; acao: string; propria?: boolean; acoes?: AcoesDoAnexo;
  disabled?: boolean; onPress: () => void;
}) {
  const c = useTheme();
  const styles = makeStyles(c);
  const cor = propria ? c.bolhaPropriaTexto : c.textPrimary;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} {...acoes}
      style={({ pressed }) => [styles.linha, pressed ? { opacity: c.pressedOpacity } : null]}>
      <Ionicons name={icone} size={28} color={cor} />
      <View style={styles.linhaTextos}>
        <Text style={[styles.resumo, { color: cor }]}>{resumo}</Text>
        <Text style={[styles.acao, { color: propria ? c.bolhaPropriaTexto : c.accentInk }]}>{acao}</Text>
      </View>
    </Pressable>
  );
}

function AbrirPdf({ api, id, papel, mensagem, aoPerderAcesso, resumo, propria, acoes }: Props & { resumo: string }) {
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
      <LinhaDoAnexo icone="document-text-outline" resumo={resumo} propria={propria} acoes={acoes} acao={estado === 'abrindo' ? text.abrindoAnexo : estado === 'falhou' ? text.repetirAnexo : text.abrirPdf}
        disabled={estado === 'abrindo'} onPress={() => { void abrir(); }} />
      {estado === 'falhou' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.erro, propria ? styles.erroNaPropria : null]}>{text.erroAnexo}</Text> : null}
    </View>
  );
}

function AbrirFoto({ api, id, papel, mensagem, aoPerderAcesso, resumo, propria, acoes }: Props & { resumo: string }) {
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
      <LinhaDoAnexo icone="image-outline" resumo={resumo} acao={text.abrirFoto} propria={propria} acoes={acoes} onPress={() => setAberta(true)} />
      {aberta ? (
        <Modal visible animationType="fade" onRequestClose={fechar}>
          <SafeAreaView accessibilityViewIsModal style={styles.visualizador}>
            {origem ? <Image source={{ uri: origem }} accessibilityLabel={resumo} resizeMode="contain" style={styles.foto} /> : null}
            {!origem && !erro ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.abrindoAnexo}</Text> : null}
            {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroAnexo}</Text> : null}
            {erro ? <SecondaryButton label={text.repetirAnexo} onPress={() => setTentativa((n) => n + 1)} /> : null}
            <SecondaryButton label={text.fecharFoto} onPress={fechar} />
            <FaixaDaBarraDoSistema sobreposta />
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
    linha: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
    linhaTextos: { flexShrink: 1, gap: 2 },
    resumo: { color: c.textPrimary, fontSize: 15, fontWeight: '600' },
    acao: { fontSize: 14, fontWeight: '700' },
    erro: { color: c.error, fontSize: 14 },
    // Vermelho sobre laranja não se lê: na bolha própria o erro usa a tinta dela.
    erroNaPropria: { color: c.bolhaPropriaTexto },
  });
}
