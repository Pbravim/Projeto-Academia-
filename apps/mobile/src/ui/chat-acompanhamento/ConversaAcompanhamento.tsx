import type { PapelNoVinculo } from '@academia/contracts';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ConversaEncerradaError, ConversaIndisponivelError, PrazoRemocaoExpiradoError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatShortDate, formatTime } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { chatText } from './translations';
import { type ChatClient, type Rascunho, rascunhoVazio, useConversaAcompanhamento } from './useConversaAcompanhamento';

interface Props {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  nome: string;
  historico: boolean;
}

export function ConversaAcompanhamento(props: Props) {
  const text = chatText[useLocale()];
  const [aberta, setAberta] = useState(false);
  const [avisoNotificacao, setAvisoNotificacao] = useState(false);
  const [rascunhoAtual, editar] = useState<Rascunho>(rascunhoVazio);
  return (
    <>
      <SecondaryButton label={`${props.historico ? text.historico : text.abrir} · ${props.nome}`} onPress={() => {
        setAberta(true);
        void props.api.habilitarNotificacoes().then((habilitada) => setAvisoNotificacao(!habilitada)).catch(() => setAvisoNotificacao(true));
      }} />
      {avisoNotificacao ? <Text accessibilityLiveRegion="polite">{text.notificacoesDesativadas}</Text> : null}
      {aberta ? <ConversaModal {...props} rascunho={rascunhoAtual} editar={editar} fechar={() => setAberta(false)} /> : null}
    </>
  );
}

function ConversaModal({ api, id, papel, nome, fechar, rascunho, editar }: Props & {
  fechar: () => void;
  rascunho: Rascunho;
  editar: (rascunho: Rascunho) => void;
}) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [erroRemocao, setErroRemocao] = useState<'falha' | 'vencido' | null>(null);
  const { consulta, consultar, paginacao, enviar, remover } = useConversaAcompanhamento({ api, id, papel, rascunho, editar });
  const pagina = consulta.estado === 'consultado' ? consulta.pagina : null;
  const anterior = pagina?.anterior;

  return (
    <Modal visible onRequestClose={fechar}>
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View accessibilityViewIsModal style={styles.tela}>
            <View style={styles.acoes}>
              <View style={styles.acao}><SecondaryButton label={text.fechar} onPress={fechar} /></View>
              <View style={styles.acao}>
                <SecondaryButton label={text.atualizar} disabled={consulta.estado === 'carregando' || rascunho.estado === 'enviando'} onPress={() => { void consultar(); }} />
              </View>
            </View>
            <Text accessibilityRole="header" style={styles.titulo}>{nome}</Text>
            {consulta.estado === 'carregando' ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text> : null}
            {consulta.estado === 'falhou' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text> : null}
            {consulta.estado === 'indisponivel' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.indisponivel}</Text> : null}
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
                    <View style={[styles.balao, item.autor === papel ? styles.meuBalao : null]}>
                      <Text style={styles.meta}>{item.autor === papel ? text.voce : text[item.autor]} · {formatShortDate(item.enviadaEm, locale)} · {formatTime(item.enviadaEm, locale)}</Text>
                      <Text selectable style={styles.texto}>{item.removidaEm ? text.removida : item.texto}</Text>
                      {item.autor === papel && !item.removidaEm && Date.now() <= Date.parse(item.enviadaEm) + 15 * 60_000 ? (
                        confirmando === item.id ? (
                          <View style={styles.acoes}>
                            <Text style={styles.meta}>{text.confirmarRemocao}</Text>
                            <View style={styles.acao}><SecondaryButton label={text.confirmar} onPress={() => {
                              void remover(item).then(() => { setConfirmando(null); setErroRemocao(null); }).catch((erro: unknown) => {
                                setConfirmando(null);
                                setErroRemocao(erro instanceof PrazoRemocaoExpiradoError ? 'vencido' : 'falha');
                                if (erro instanceof ConversaEncerradaError || erro instanceof ConversaIndisponivelError) void consultar();
                              });
                            }} /></View>
                            <View style={styles.acao}><SecondaryButton label={text.cancelar} onPress={() => setConfirmando(null)} /></View>
                          </View>
                      ) : <SecondaryButton label={text.remover} onPress={() => { setConfirmando(item.id); setErroRemocao(null); }} />
                      ) : null}
                    </View>
                  )}
                />
                {pagina.podeEnviar ? <ComporMensagem {...{ rascunho, editar, enviar }} /> : (
                  <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.somenteLeitura}</Text>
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

function ComporMensagem({ rascunho, editar, enviar }: {
  rascunho: Rascunho;
  editar: (rascunho: Rascunho) => void;
  enviar: () => Promise<void>;
}) {
  const text = chatText[useLocale()];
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
    acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    acao: { flexGrow: 1, flexBasis: 132, minWidth: 0 },
    entrada: {
      minHeight: 48, maxHeight: 112, padding: 8, backgroundColor: c.inputBg,
      borderColor: c.textSecondary, borderWidth: 1, borderRadius: 12, color: c.inputText, fontSize: 16, textAlignVertical: 'top',
    },
  });
}
