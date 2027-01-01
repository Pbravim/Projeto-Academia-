import type { PapelNoVinculo } from '@academia/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { ConversaEncerradaError, ConversaIndisponivelError, PrazoRemocaoExpiradoError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { BotaoIcone } from '../shared/components/BotaoIcone';
import { JanelaDoApp } from '../shared/components/JanelaDoApp';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { AcoesDaMensagem } from './AcoesDaMensagem';
import { BolhaMensagem, BolhaPendente } from './BolhaMensagem';
import { ComporMensagem } from './ComporMensagem';
import { type LinhaDaConversa, linhasDaConversa, PRAZO_DE_REMOCAO_MS, rotuloDoDia } from './linhasDaConversa';
import { chatText, textoSomenteLeitura } from './translations';
import { type AnexoPendente, useAnexosDaConsulta, useDescarteAoDesmontar } from './useAnexosConversa';
import { type ChatClient, type EditarRascunho, type Rascunho, rascunhoVazio, semEnvio, useConversaAcompanhamento } from './useConversaAcompanhamento';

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
  editar: EditarRascunho;
  anexo: AnexoPendente | null;
  editarAnexo: (anexo: AnexoPendente | null) => void;
}) {
  const text = chatText[useLocale()];
  const c = useTheme();
  const styles = makeStyles(c);
  const conversa = useConversaAcompanhamento({ api, id, papel, rascunho, editar });
  const { consulta, consultar, atualizar, atualizacao, incorporar, perderAcesso } = conversa;
  const pagina = consulta.estado === 'consultado' ? consulta.pagina : null;
  const anexos = useAnexosDaConsulta({ api, id, papel, consulta, consultar, incorporar, perderAcesso, pendente: anexo, editarPendente: editarAnexo });
  const ocupada = consulta.estado === 'carregando' || atualizacao === 'carregando';

  return (
    <JanelaDoApp teclado="sempre" titulo={nome} voltar={rotuloVoltar ?? text.fechar} onVoltar={fechar}
      acao={<BotaoIcone icone="refresh" rotulo={text.atualizar} cor={ocupada ? c.tabText : c.tabBarText} disabled={ocupada}
        onPress={() => { void (pagina ? atualizar(true) : consultar()); }} />}
      rodape={pagina?.podeEnviar ? <ComporMensagem {...{ rascunho, editar, anexo, anexos }} enviar={() => { void conversa.enviar(); }} /> : null}>
      <View style={styles.tela}>
        {atualizacao === 'falhou' ? <Cartao erro texto={text.erroAtualizar} /> : null}
        {pagina ? <Mensagens {...{ api, id, papel, rascunho, editar, conversa, pagina }} /> : (
          <EstadoConsulta estado={consulta.estado} repetir={() => { void consultar(); }} />
        )}
        {conversa.visivel ? null : <View style={styles.cobertura} />}
        {pagina && !pagina.podeEnviar ? (
          <Cartao texto={textoSomenteLeitura(text, papel, pagina.motivoSomenteLeitura, pagina.vinculoEmConsulta)} />
        ) : null}
      </View>
    </JanelaDoApp>
  );
}

type Conversa = ReturnType<typeof useConversaAcompanhamento>;
type Pagina = Extract<Conversa['consulta'], { estado: 'consultado' }>['pagina'];

/** A hora de agora, renovada de tempos em tempos: o prazo de remoção e o "Hoje" vencem com a tela aberta. */
function useAgora() {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return agora;
}

/** Longe do fim da conversa, a mensagem que chega não puxa a leitura: aparece um botão para descer. */
const LONGE_DO_FIM = 160;
const MANTER_POSICAO = { minIndexForVisible: 0, autoscrollToTopThreshold: LONGE_DO_FIM };

function useFimDaConversa(ultima: LinhaDaConversa['mensagem'] | undefined, papel: PapelNoVinculo, tentativa: string | undefined) {
  const lista = useRef<FlatList<ItemDaLista>>(null);
  const longe = useRef(false);
  const [novas, setNovas] = useState(false);
  const vista = useRef(ultima?.id);
  const descer = useCallback(() => {
    setNovas(false);
    lista.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);
  const { id, autor } = ultima ?? {};
  useEffect(() => {
    if (!id || vista.current === id) return;
    vista.current = id;
    if (autor === papel) descer();
    else if (longe.current) setNovas(true);
  }, [autor, descer, id, papel]);
  // A mensagem que acabou de sair, e a falha dela, aparecem no fim.
  const saida = useRef(tentativa);
  useEffect(() => {
    if (tentativa && saida.current !== tentativa) descer();
    saida.current = tentativa;
  }, [descer, tentativa]);
  const aoRolar = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    longe.current = nativeEvent.contentOffset.y > LONGE_DO_FIM;
    if (!longe.current) setNovas(false);
  }, []);
  return { lista, novas, descer, aoRolar };
}

type ItemDaLista = LinhaDaConversa | { id: string; pendente: true };

function Mensagens({ api, id, papel, rascunho, editar, conversa, pagina }: {
  api: ChatClient; id: string; papel: PapelNoVinculo; rascunho: Rascunho; editar: EditarRascunho; conversa: Conversa; pagina: Pagina;
}) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  const agora = useAgora();
  const { consultar, paginacao, perderAcesso } = conversa;
  const [acoes, setAcoes] = useState<{ linha: LinhaDaConversa; confirmando: boolean } | null>(null);
  const [erroRemocao, setErroRemocao] = useState<'falha' | 'vencido' | null>(null);
  const abrirAcoes = useCallback((linha: LinhaDaConversa) => setAcoes({ linha, confirmando: false }), []);
  const pedirRemocao = useCallback((linha: LinhaDaConversa) => { setErroRemocao(null); setAcoes({ linha, confirmando: true }); }, []);
  const linhas = useMemo(() => linhasDaConversa(pagina.mensagens), [pagina.mensagens]);
  const pendente = rascunho.estado === 'editando' ? null : rascunho;
  const { lista, novas, descer, aoRolar } = useFimDaConversa(linhas[0]?.mensagem, papel, pendente?.dados.tentativaId);
  const itens: ItemDaLista[] = pendente ? [{ id: `pendente-${pendente.dados.tentativaId}`, pendente: true }, ...linhas] : linhas;
  const podeRemover = ({ mensagem }: LinhaDaConversa) => pagina.podeEnviar && mensagem.autor === papel && !mensagem.removidaEm
    && agora <= Date.parse(mensagem.enviadaEm) + PRAZO_DE_REMOCAO_MS;

  const remover = ({ mensagem }: LinhaDaConversa) => {
    setAcoes(null);
    void conversa.remover(mensagem).then(() => setErroRemocao(null)).catch((erro: unknown) => {
      setErroRemocao(erro instanceof PrazoRemocaoExpiradoError ? 'vencido' : 'falha');
      if (erro instanceof ConversaEncerradaError || erro instanceof ConversaIndisponivelError) void consultar();
    });
  };
  const desenhar = (item: ItemDaLista) => {
    if (!('pendente' in item)) {
      return (
        <BolhaMensagem {...{ api, id, papel, perderAcesso, abrirAcoes, pedirRemocao }} linha={item} removivel={podeRemover(item)}
          dia={item.abreDia ? rotuloDoDia(item.mensagem.enviadaEm, agora, locale, text) : undefined} />
      );
    }
    return pendente ? <BolhaPendente rascunho={pendente} reenviar={() => { void conversa.enviar(); }} descartar={() => editar(semEnvio)} /> : null;
  };

  return (
    <View style={styles.area}>
      {itens.length ? (
        <FlatList
          ref={lista}
          style={styles.area}
          contentContainerStyle={styles.conteudo}
          data={itens}
          inverted
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item) => item.id}
          maintainVisibleContentPosition={MANTER_POSICAO}
          onScroll={aoRolar}
          scrollEventThrottle={100}
          ListFooterComponent={pagina.anterior ? (
            <View style={styles.anteriores}>
              {paginacao === 'falhou' ? <Cartao erro texto={text.erroConsulta} /> : null}
              <SecondaryButton label={paginacao === 'carregando' ? text.carregar : text.anteriores} disabled={paginacao === 'carregando'}
                onPress={() => { void consultar(pagina.anterior!); }} />
            </View>
          ) : null}
          renderItem={({ item }) => desenhar(item)}
        />
      ) : <View style={styles.centro}><Cartao titulo={text.vazia} texto={pagina.podeEnviar ? text.vaziaDica : undefined} /></View>}
      {novas ? (
        <Pressable accessibilityRole="button" onPress={descer} style={({ pressed }) => [styles.novas, pressed ? styles.pressionado : null]}>
          <Text accessibilityLiveRegion="polite" style={styles.novasTexto}>{text.novas}</Text>
        </Pressable>
      ) : null}
      {erroRemocao ? <Cartao erro texto={erroRemocao === 'vencido' ? text.prazoRemocaoVencido : text.erroRemocao} /> : null}
      {acoes ? (
        <AcoesDaMensagem mensagem={acoes.linha.mensagem} removivel={podeRemover(acoes.linha)} confirmando={acoes.confirmando}
          pedirConfirmacao={() => pedirRemocao(acoes.linha)} confirmar={() => remover(acoes.linha)} fechar={() => setAcoes(null)} />
      ) : null}
    </View>
  );
}

function EstadoConsulta({ estado, repetir }: { estado: Conversa['consulta']['estado']; repetir: () => void }) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  if (estado === 'carregando') return <View style={styles.centro}><Cartao texto={text.carregar} /></View>;
  return (
    <View style={styles.centro}>
      <Cartao erro texto={estado === 'falhou' ? text.erroConsulta : text.indisponivel} />
      {estado === 'falhou' ? <View style={styles.repetir}><SecondaryButton label={text.tentar} onPress={repetir} /></View> : null}
    </View>
  );
}

/** Aviso da conversa em cartão; o erro usa o vermelho do tema, que só se lê bem sobre `card`. */
function Cartao({ titulo, texto, erro = false }: { titulo?: string; texto?: string; erro?: boolean }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.cartao}>
      {titulo ? <Text style={styles.cartaoTitulo}>{titulo}</Text> : null}
      {texto ? (
        <Text accessibilityRole={erro ? 'alert' : undefined} accessibilityLiveRegion={erro ? 'assertive' : 'polite'}
          style={erro ? styles.cartaoErro : styles.cartaoTexto}>{texto}</Text>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    area: { flex: 1 },
    // Fora do primeiro plano, a conversa não aparece na lista de apps recentes.
    cobertura: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1, backgroundColor: c.background },
    tela: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', gap: 8 },
    conteudo: { paddingHorizontal: 20, paddingVertical: 12 },
    anteriores: { gap: 8, paddingVertical: 8 },
    centro: { flex: 1, justifyContent: 'center', gap: 12 },
    cartao: {
      gap: 6, marginHorizontal: 20, marginVertical: 8, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    repetir: { marginHorizontal: 20 },
    cartaoTitulo: { color: c.textPrimary, fontSize: 16, fontWeight: '800', textAlign: 'center' },
    cartaoTexto: { color: c.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    cartaoErro: { color: c.error, fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
    novas: {
      position: 'absolute', bottom: 12, alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24,
      backgroundColor: c.accent,
    },
    novasTexto: { color: c.accentText, fontSize: 14, fontWeight: '800' },
    pressionado: { opacity: c.pressedOpacity },
    meta: { color: c.textMeta, fontSize: 14, fontWeight: '600' },
  });
}
