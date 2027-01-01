import type { MensagemAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ConversaEncerradaError, ConversaIndisponivelError, PrazoRemocaoExpiradoError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatShortDate, formatTime } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { AnexoMensagem, descricaoAnexo, tamanhoLegivel } from './AnexoMensagem';
import { chatText, textoSomenteLeitura } from './translations';
import { type AnexoPendente, type useAnexosConversa, useAnexosDaConsulta, useDescarteAoDesmontar } from './useAnexosConversa';
import { type ChatClient, type Rascunho, rascunhoVazio, useConversaAcompanhamento } from './useConversaAcompanhamento';

interface Props {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  nome: string;
  historico: boolean;
  /** Texto do botão que fecha a conversa; o padrão fala dos vínculos, de onde ela costuma abrir. */
  rotuloVoltar?: string;
}

export function ConversaAcompanhamento(props: Props) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  const [aberta, setAberta] = useState(false);
  const [avisoNotificacao, setAvisoNotificacao] = useState(false);
  const [rascunhoAtual, editar] = useState<Rascunho>(rascunhoVazio);
  const [anexoPendente, editarAnexo] = useState<AnexoPendente | null>(null);
  useDescarteAoDesmontar(props.api, anexoPendente);
  return (
    <>
      <SecondaryButton label={`${props.historico ? text.historico : text.abrir} · ${props.nome}`} onPress={() => {
        setAberta(true);
        void props.api.habilitarNotificacoes().then((habilitada) => setAvisoNotificacao(!habilitada)).catch(() => setAvisoNotificacao(true));
      }} />
      {avisoNotificacao ? <Text accessibilityLiveRegion="polite" style={styles.meta}>{text.notificacoesDesativadas}</Text> : null}
      {aberta ? (
        <ConversaModal {...props} rascunho={rascunhoAtual} editar={editar} anexo={anexoPendente} editarAnexo={editarAnexo} fechar={() => setAberta(false)} />
      ) : null}
    </>
  );
}

function ConversaModal({ api, id, papel, nome, rotuloVoltar, fechar, rascunho, editar, anexo, editarAnexo }: Props & {
  fechar: () => void;
  rascunho: Rascunho;
  editar: (rascunho: Rascunho) => void;
  anexo: AnexoPendente | null;
  editarAnexo: (anexo: AnexoPendente | null) => void;
}) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [erroRemocao, setErroRemocao] = useState<'falha' | 'vencido' | null>(null);
  const { consulta, consultar, paginacao, enviar, remover, incorporar, perderAcesso } = useConversaAcompanhamento({ api, id, papel, rascunho, editar });
  const pagina = consulta.estado === 'consultado' ? consulta.pagina : null;
  const anexos = useAnexosDaConsulta({ api, id, papel, consulta, consultar, incorporar, perderAcesso, pendente: anexo, editarPendente: editarAnexo });
  const anterior = pagina?.anterior;
  const confirmarRemocao = (item: MensagemAcompanhamento) => {
    void remover(item).then(() => { setConfirmando(null); setErroRemocao(null); }).catch((erro: unknown) => {
      setConfirmando(null);
      setErroRemocao(erro instanceof PrazoRemocaoExpiradoError ? 'vencido' : 'falha');
      if (erro instanceof ConversaEncerradaError || erro instanceof ConversaIndisponivelError) void consultar();
    });
  };

  return (
    <Modal visible onRequestClose={fechar}>
      <SafeAreaView style={styles.safe}>
        {/* Também no Android: de borda a borda, a janela não encolhe com o teclado. */}
        <KeyboardAvoidingView style={styles.safe} behavior="padding">
          <View accessibilityViewIsModal style={styles.tela}>
            <View style={styles.acoes}>
              <View style={styles.acao}><SecondaryButton label={rotuloVoltar ?? text.fechar} onPress={fechar} /></View>
              <View style={styles.acao}>
                <SecondaryButton label={text.atualizar} disabled={consulta.estado === 'carregando' || rascunho.estado === 'enviando'} onPress={() => { void consultar(); }} />
              </View>
            </View>
            <Text accessibilityRole="header" style={styles.titulo}>{nome}</Text>
            <EstadoConsulta estado={consulta.estado} />
            {pagina ? (
              <>
                <FlatList
                  style={styles.lista}
                  data={[...pagina.mensagens].reverse()}
                  inverted
                  keyboardShouldPersistTaps="handled"
                  keyExtractor={(mensagem) => mensagem.id}
                  ListEmptyComponent={<Text style={styles.texto}>{text.vazia}</Text>}
                  ListFooterComponent={anterior ? (
                    <View style={styles.anteriores}>
                      {paginacao === 'falhou' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text> : null}
                      <SecondaryButton label={paginacao === 'carregando' ? text.carregar : text.anteriores} disabled={paginacao === 'carregando'} onPress={() => { void consultar(anterior); }} />
                    </View>
                  ) : null}
                  renderItem={({ item }) => (
                    <BalaoMensagem {...{ api, id, papel, item, perderAcesso }} confirmando={confirmando === item.id}
                      confirmar={() => confirmarRemocao(item)} cancelar={() => setConfirmando(null)}
                      pedirConfirmacao={() => { setConfirmando(item.id); setErroRemocao(null); }} />
                  )}
                />
                {pagina.podeEnviar ? <ComporMensagem {...{ rascunho, editar, enviar, anexo, anexos }} /> : (
                  <Text accessibilityLiveRegion="polite" style={styles.texto}>
                    {textoSomenteLeitura(text, papel, pagina.motivoSomenteLeitura, pagina.vinculoEmConsulta)}
                  </Text>
                )}
              </>
            ) : null}
            {erroRemocao ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{erroRemocao === 'vencido' ? text.prazoRemocaoVencido : text.erroRemocao}</Text> : null}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function EstadoConsulta({ estado }: { estado: ReturnType<typeof useConversaAcompanhamento>['consulta']['estado'] }) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  if (estado === 'carregando') return <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text>;
  if (estado === 'consultado') return null;
  return (
    <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>
      {estado === 'falhou' ? text.erroConsulta : text.indisponivel}
    </Text>
  );
}

function BalaoMensagem({ api, id, papel, item, perderAcesso, confirmando, confirmar, cancelar, pedirConfirmacao }: {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  item: MensagemAcompanhamento;
  perderAcesso: () => void;
  confirmando: boolean;
  confirmar: () => void;
  cancelar: () => void;
  pedirConfirmacao: () => void;
}) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  const minha = item.autor === papel;
  const removivel = minha && !item.removidaEm && Date.now() <= Date.parse(item.enviadaEm) + 15 * 60_000;
  return (
    <View style={[styles.balao, minha ? styles.meuBalao : null]}>
      <Text style={styles.meta}>{minha ? text.voce : text[item.autor]} · {formatShortDate(item.enviadaEm, locale)} · {formatTime(item.enviadaEm, locale)}</Text>
      {item.anexo && !item.removidaEm ? (
        <AnexoMensagem api={api} id={id} papel={papel} mensagem={{ ...item, anexo: item.anexo }} aoPerderAcesso={perderAcesso} />
      ) : <Text selectable style={styles.texto}>{item.removidaEm ? text.removida : item.texto}</Text>}
      {removivel && confirmando ? (
        <View style={styles.acoes}>
          <Text style={styles.meta}>{text.confirmarRemocao}</Text>
          <View style={styles.acao}><SecondaryButton label={text.confirmar} onPress={confirmar} /></View>
          <View style={styles.acao}><SecondaryButton label={text.cancelar} onPress={cancelar} /></View>
        </View>
      ) : null}
      {removivel && !confirmando ? <SecondaryButton label={text.remover} onPress={pedirConfirmacao} /> : null}
    </View>
  );
}

function ComporMensagem({ rascunho, editar, enviar, anexo, anexos }: {
  rascunho: Rascunho;
  editar: (rascunho: Rascunho) => void;
  enviar: () => Promise<void>;
  anexo: AnexoPendente | null;
  anexos: ReturnType<typeof useAnexosConversa>;
}) {
  const text = chatText[useLocale()];
  const arquivo = <ComporAnexo anexo={anexo} anexos={anexos} />;
  const styles = makeStyles(useTheme());
  const acionarEnvio = () => { void enviar(); };
  if (rascunho.estado !== 'editando') {
    return (
      <View style={styles.composicao}>
        <Text numberOfLines={2} style={styles.texto}>{rascunho.dados.texto}</Text>
        {rascunho.estado === 'enviando' ? (
          <Text accessibilityLiveRegion="polite" style={styles.meta}>{text.enviando}</Text>
        ) : (
          <>
            <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroEnvio}</Text>
            <View style={styles.acoes}>
              <View style={styles.acao}><SecondaryButton label={text.reenviar} onPress={acionarEnvio} /></View>
              <View style={styles.acao}><SecondaryButton label={text.descartar} onPress={() => editar(rascunhoVazio)} /></View>
            </View>
          </>
        )}
        {arquivo}
      </View>
    );
  }
  return (
    <View style={styles.composicao}>
      <Text style={styles.meta}>{text.mensagem}</Text>
      <TextInput
        accessibilityLabel={text.mensagem}
        multiline
        maxLength={2000}
        value={rascunho.texto}
        onChangeText={(texto) => editar({ estado: 'editando', texto })}
        style={styles.entrada}
      />
      <SecondaryButton label={text.enviar} disabled={!rascunho.texto.trim()} onPress={acionarEnvio} />
      {arquivo}
    </View>
  );
}

function ComporAnexo({ anexo, anexos }: { anexo: AnexoPendente | null; anexos: ReturnType<typeof useAnexosConversa> }) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  if (!anexos.disponivel) return null;
  const erros = { tipo: text.anexoTipo, tamanho: text.anexoTamanho, recusado: text.anexoRecusado, selecao: text.anexoSelecao };
  return (
    <View style={styles.composicao}>
      {anexo ? (
        <View style={styles.anexoPendente}>
          <Text style={styles.meta}>{descricaoAnexo(anexo.arquivo.tipo, locale)} · {tamanhoLegivel(anexo.arquivo.tamanho, locale)}</Text>
          {anexo.estado === 'enviando' ? (
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(anexo.progresso * 100) }}>
              <Text accessibilityLiveRegion="polite" style={styles.meta}>{text.enviandoAnexo} · {Math.round(anexo.progresso * 100)}%</Text>
              <View style={styles.trilha}><View style={[styles.progresso, { width: `${Math.round(anexo.progresso * 100)}%` }]} /></View>
            </View>
          ) : (
            <>
              <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroEnvioAnexo}</Text>
              <View style={styles.acoes}>
                <View style={styles.acao}><SecondaryButton label={text.reenviarAnexo} onPress={() => { void anexos.reenviar(); }} /></View>
                <View style={styles.acao}><SecondaryButton label={text.descartarAnexo} onPress={anexos.descartar} /></View>
              </View>
            </>
          )}
        </View>
      ) : (
        <View style={styles.acoes}>
          <View style={styles.acao}><SecondaryButton label={text.anexarFoto} onPress={() => { void anexos.anexar('foto'); }} /></View>
          <View style={styles.acao}><SecondaryButton label={text.anexarPdf} onPress={() => { void anexos.anexar('pdf'); }} /></View>
        </View>
      )}
      {anexos.erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{erros[anexos.erro]}</Text> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.background },
    tela: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 12, gap: 8 },
    titulo: { color: c.textPrimary, fontSize: 21, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 16 },
    meta: { color: c.textMeta, fontSize: 14, fontWeight: '600' },
    lista: { flex: 1 },
    anteriores: { gap: 8, paddingVertical: 8 },
    balao: { maxWidth: '90%', alignSelf: 'flex-start', backgroundColor: c.card, borderRadius: 12, marginVertical: 4, padding: 12, gap: 4 },
    meuBalao: { alignSelf: 'flex-end', backgroundColor: c.accentLight },
    composicao: { gap: 8 },
    anexoPendente: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: c.card },
    trilha: { height: 6, borderRadius: 3, backgroundColor: c.inputBg, overflow: 'hidden', marginTop: 4 },
    progresso: { height: 6, backgroundColor: c.accent },
    acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    acao: { flexGrow: 1, flexBasis: 132, minWidth: 0 },
    entrada: {
      minHeight: 48, maxHeight: 112, padding: 8, backgroundColor: c.inputBg,
      borderColor: c.textSecondary, borderWidth: 1, borderRadius: 12, color: c.inputText, fontSize: 16, textAlignVertical: 'top',
    },
  });
}
