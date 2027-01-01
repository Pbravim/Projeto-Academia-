import type {
  AvaliacaoCompartilhada, AvaliacaoCompartilhavel, ItemCompartilhado, PapelNoVinculo, TipoItemCompartilhavel,
} from '@academia/contracts';
import * as Network from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { acompanhamentoSomenteLeitura } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';
import { type VinculoAcompanhamentoApi, VinculoAcompanhamentoApiError } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { DadosAvaliacao } from '../avaliacoes/DadosAvaliacao';
import { FotoProtegida } from '../avaliacoes/FotoProtegida';
import { ConfirmDialog } from '../shared/components/ConfirmDialog';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

const textos = {
  'pt-BR': {
    titulo: 'Compartilhar fotos e avaliações',
    descricao: 'Escolha cada item separadamente. A autorização vale só para este vínculo e não muda o compartilhamento de sessões. A avaliação vai inteira: sexo, data de nascimento, medidas, dobras cutâneas e percentual de gordura, testes e os textos de objetivos, experiência, limitações e observações. A foto informa também a pose e a data da avaliação.',
    avaliacao: 'Avaliação de', foto: 'Foto', da: 'da avaliação de', revisao: 'revisão',
    revisaoAntiga: (concedida: number, atual: number) => `Compartilhada a revisão ${concedida}. A revisão ${atual} ainda não foi compartilhada.`,
    compartilharAtual: (atual: number) => `Compartilhar a revisão ${atual}`,
    compartilhado: 'compartilhado', naoCompartilhado: 'não compartilhado', salvando: 'Salvando…',
    carregando: 'Consultando itens…', vazio: 'Nenhuma avaliação publicada para compartilhar.', mais: 'Carregar mais', atualizar: 'Atualizar lista',
    erro: 'Não foi possível consultar. Tente novamente com conexão.', erroItem: 'Não foi possível salvar este item. Tente novamente.',
    mudou: 'Este item mudou ou não está mais disponível. A lista foi recarregada.',
    somenteLeitura: 'Este acompanhamento está somente para leitura no momento. Não é possível compartilhar novos itens.',
    recebidos: 'Itens compartilhados com você', semItens: 'Nenhum item compartilhado neste vínculo.',
    offline: 'Sem conexão. Os itens compartilhados foram removidos desta tela.',
    erroAcesso: 'O acesso a este item ou ao vínculo não está mais ativo. Os resultados foram removidos.',
    abrir: 'Ver', fechar: 'Ocultar', fotoEm: 'Foto compartilhada em',
    revogarTitulo: 'Revogar compartilhamento?', revogar: 'Revogar', cancelar: 'Cancelar',
    revogarMensagem: (item: string, nome: string) => `${nome} deixa de ter acesso a: ${item}. Os outros itens compartilhados não mudam.`,
    semVolta: 'Não será possível compartilhar de novo no momento.',
  },
  en: {
    titulo: 'Share photos and assessments',
    descricao: 'Choose each item separately. Access applies only to this relationship and does not change session sharing. The whole assessment is shared: sex, date of birth, measurements, skinfolds and body fat percentage, tests, and the goals, experience, limitations and notes texts. A photo also shows its pose and assessment date.',
    avaliacao: 'Assessment from', foto: 'Photo', da: 'from the assessment of', revisao: 'revision',
    revisaoAntiga: (concedida: number, atual: number) => `Revision ${concedida} is shared. Revision ${atual} is not shared yet.`,
    compartilharAtual: (atual: number) => `Share revision ${atual}`,
    compartilhado: 'shared', naoCompartilhado: 'not shared', salvando: 'Saving…',
    carregando: 'Loading items…', vazio: 'No published assessments to share.', mais: 'Load more', atualizar: 'Refresh list',
    erro: 'Could not load. Try again while connected.', erroItem: 'Could not save this item. Try again.',
    mudou: 'This item changed or is no longer available. The list was refreshed.',
    somenteLeitura: 'This coaching relationship is read-only right now. New items cannot be shared.',
    recebidos: 'Items shared with you', semItens: 'No items shared in this relationship.',
    offline: 'Offline. Shared items were cleared from this screen.',
    erroAcesso: 'Access to this item or relationship is no longer active. Results were cleared.',
    abrir: 'View', fechar: 'Hide', fotoEm: 'Photo shared on',
    revogarTitulo: 'Revoke sharing?', revogar: 'Revoke', cancelar: 'Cancel',
    revogarMensagem: (item: string, nome: string) => `${nome} loses access to: ${item}. Other shared items do not change.`,
    semVolta: 'You will not be able to share it again for now.',
  },
};
type Texto = typeof textos['pt-BR'];

export type ItensClient = Pick<VinculoAcompanhamentoApi, 'listarItensCompartilhaveis' | 'concederItem' | 'revogarItem'
  | 'listarItensCompartilhados' | 'lerAvaliacaoCompartilhada' | 'abrirFotoCompartilhada'>;
interface Props { api: ItensClient; vinculoId: string; nome: string; papel: PapelNoVinculo }

function dataCivil(valor: string, locale: string) {
  const [ano, mes, dia] = valor.split('-').map(Number);
  return new Date(ano, mes - 1, dia).toLocaleDateString(locale);
}

const mudancaDeAcesso = (erro: unknown) => erro instanceof VinculoAcompanhamentoApiError && [403, 404, 409].includes(erro.status);

export function CompartilhamentoItensVinculo(props: Props) {
  const locale = useLocale();
  const text = textos[locale === 'pt-BR' ? 'pt-BR' : 'en'];
  const styles = makeStyles(useTheme());
  return <View style={styles.root}>
    <Text accessibilityRole="header" style={styles.heading}>{props.papel === 'aluno' ? text.titulo : text.recebidos}</Text>
    {props.papel === 'aluno'
      ? <SelecaoAluno key={props.vinculoId} {...props} text={text} locale={locale} />
      : <ItensPersonal key={props.vinculoId} {...props} text={text} locale={locale} />}
  </View>;
}

function SelecaoAluno({ api, vinculoId, nome, text, locale }: Props & { text: Texto; locale: string }) {
  const styles = makeStyles(useTheme());
  const [itens, setItens] = useState<AvaliacaoCompartilhavel[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState<string | null>(null);
  const [erroItem, setErroItem] = useState<{ chave: string; mensagem: string } | null>(null);
  // Chave do item recusado por o acompanhamento estar só para leitura. Vale até a lista ser reconsultada.
  const [somenteLeitura, setSomenteLeitura] = useState<string | null>(null);
  const [aRevogar, setARevogar] = useState<{ tipo: TipoItemCompartilhavel; id: string; rotulo: string } | null>(null);
  const geracao = useRef(0);
  // Trava síncrona: o estado só muda no próximo desenho, tarde demais para o toque duplo.
  const emGravacao = useRef(false);

  const consultar = useCallback(async (depoisDe?: string) => {
    const atual = ++geracao.current;
    setCarregando(true); setErro(null); setSomenteLeitura(null);
    try {
      const pagina = await api.listarItensCompartilhaveis(vinculoId, depoisDe);
      if (geracao.current !== atual) return;
      setItens((anteriores) => depoisDe && anteriores ? [...anteriores, ...pagina.itens] : pagina.itens);
      setCursor(pagina.proximoCursor);
    } catch {
      // Sem a lista não há "próxima página": o cursor antigo mostraria a segunda página como se fosse a lista toda.
      if (geracao.current === atual) { setItens(null); setCursor(null); setErro(text.erro); }
    } finally { if (geracao.current === atual) setCarregando(false); }
  }, [api, vinculoId, text.erro]);
  useEffect(() => { void consultar(); }, [consultar]);
  // Voltar ao app reconsulta: é a saída do "só para leitura", que não mostra "Atualizar lista".
  useEffect(() => {
    const app = AppState.addEventListener('change', (status) => {
      if (status === 'active' && !emGravacao.current) void consultar();
    });
    return () => app.remove();
  }, [consultar]);

  async function alterar(tipo: TipoItemCompartilhavel, id: string, compartilhar: boolean, revisao?: number) {
    if (emGravacao.current) return;
    emGravacao.current = true;
    const chave = `${tipo}:${id}`;
    setPendente(chave); setErroItem(null);
    try {
      const estado = compartilhar ? await api.concederItem(vinculoId, tipo, id, revisao) : await api.revogarItem(vinculoId, tipo, id);
      setItens((lista) => lista?.map((avaliacao) => tipo === 'avaliacao'
        ? avaliacao.id === id ? { ...avaliacao, revisaoCompartilhada: estado.compartilhado ? estado.revisao : null } : avaliacao
        : { ...avaliacao, fotos: avaliacao.fotos.map((foto) => foto.id === id ? { ...foto, compartilhada: estado.compartilhado } : foto) }) ?? lista);
    } catch (falha) {
      if (acompanhamentoSomenteLeitura(falha)) setSomenteLeitura(chave);
      else if (mudancaDeAcesso(falha)) { setErroItem({ chave, mensagem: text.mudou }); void consultar(); }
      else setErroItem({ chave, mensagem: text.erroItem });
    } finally { emGravacao.current = false; setPendente(null); }
  }

  // Durante a reconsulta também: a resposta dela, mais antiga, apagaria o que fosse gravado agora.
  const ocupado = pendente !== null || carregando;
  // Só para leitura: repetir não muda a resposta, então compartilhar fica desabilitado; revogar segue disponível.
  const semCompartilhar = ocupado || somenteLeitura !== null;
  return <View style={styles.group}>
    <Text style={styles.muted}>{nome} · {text.descricao}</Text>
    {carregando && !itens ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{text.carregando}</Text> : null}
    {erro ? <Text accessibilityRole="alert" style={styles.error}>{erro}</Text> : null}
    {itens && !itens.length ? <Text style={styles.body}>{text.vazio}</Text> : null}
    {itens?.map((avaliacao) => {
      const dia = dataCivil(avaliacao.data, locale);
      const chave = `avaliacao:${avaliacao.id}`;
      const desatualizada = avaliacao.revisaoCompartilhada !== null && avaliacao.revisaoCompartilhada < avaliacao.revisaoAtual;
      return <View key={avaliacao.id} style={styles.item}>
        <Opcao rotulo={`${text.avaliacao} ${dia} · ${text.revisao} ${avaliacao.revisaoCompartilhada ?? avaliacao.revisaoAtual}`}
          marcado={avaliacao.revisaoCompartilhada !== null} salvando={pendente === chave} desabilitado={avaliacao.revisaoCompartilhada === null ? semCompartilhar : ocupado} text={text}
          onPress={() => {
            if (avaliacao.revisaoCompartilhada === null) void alterar('avaliacao', avaliacao.id, true, avaliacao.revisaoAtual);
            else setARevogar({ tipo: 'avaliacao', id: avaliacao.id, rotulo: `${text.avaliacao} ${dia}` });
          }} />
        {desatualizada ? <>
          <Text style={styles.muted}>{text.revisaoAntiga(avaliacao.revisaoCompartilhada!, avaliacao.revisaoAtual)}</Text>
          <SecondaryButton disabled={semCompartilhar} label={text.compartilharAtual(avaliacao.revisaoAtual)}
            onPress={() => { void alterar('avaliacao', avaliacao.id, true, avaliacao.revisaoAtual); }} />
        </> : null}
        {somenteLeitura === chave ? <Text accessibilityRole="alert" style={styles.error}>{text.somenteLeitura}</Text> : null}
        {erroItem?.chave === chave ? <Text accessibilityRole="alert" style={styles.error}>{erroItem.mensagem}</Text> : null}
        {avaliacao.fotos.map((foto, indice) => {
          const chaveFoto = `foto:${foto.id}`;
          const rotuloFoto = `${text.foto} ${indice + 1} ${text.da} ${dia}`;
          return <View key={foto.id} style={styles.foto}>
            <Opcao rotulo={rotuloFoto} marcado={foto.compartilhada} salvando={pendente === chaveFoto}
              desabilitado={foto.compartilhada ? ocupado : semCompartilhar} text={text} onPress={() => {
                if (foto.compartilhada) setARevogar({ tipo: 'foto', id: foto.id, rotulo: rotuloFoto });
                else void alterar('foto', foto.id, true);
              }} />
            {somenteLeitura === chaveFoto ? <Text accessibilityRole="alert" style={styles.error}>{text.somenteLeitura}</Text> : null}
            {erroItem?.chave === chaveFoto ? <Text accessibilityRole="alert" style={styles.error}>{erroItem.mensagem}</Text> : null}
          </View>;
        })}
      </View>;
    })}
    {cursor ? <SecondaryButton disabled={carregando} label={text.mais} onPress={() => { void consultar(cursor); }} /> : null}
    {erro ? <SecondaryButton disabled={carregando} label={text.atualizar} onPress={() => { void consultar(); }} /> : null}
    {/* Montado só quando há o que confirmar. Revogar não tem volta enquanto o acompanhamento está só para leitura. */}
    {aRevogar ? <ConfirmDialog visible destructive title={text.revogarTitulo} confirmLabel={text.revogar} cancelLabel={text.cancelar}
      message={[text.revogarMensagem(aRevogar.rotulo, nome), somenteLeitura === null ? '' : text.semVolta].filter(Boolean).join(' ')}
      onCancel={() => setARevogar(null)}
      onConfirm={() => { setARevogar(null); void alterar(aRevogar.tipo, aRevogar.id, false); }} /> : null}
  </View>;
}

function Opcao({ rotulo, marcado, salvando, desabilitado, onPress, text }: {
  rotulo: string; marcado: boolean; salvando: boolean; desabilitado: boolean; onPress: () => void; text: Texto;
}) {
  const c = useTheme();
  const styles = makeStyles(c);
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={rotulo}
    accessibilityState={{ checked: marcado, disabled: desabilitado, busy: salvando }} disabled={desabilitado} onPress={onPress}
    style={({ pressed }) => [styles.opcao, pressed && !desabilitado ? { opacity: c.pressedOpacity } : null, desabilitado ? styles.desabilitado : null]}>
    <View style={[styles.caixa, marcado ? styles.caixaMarcada : null]}>
      {marcado ? <Text style={styles.marca}>✓</Text> : null}
    </View>
    <View style={styles.opcaoTexto}>
      <Text style={styles.body}>{rotulo}</Text>
      <Text style={styles.muted}>{salvando ? text.salvando : marcado ? text.compartilhado : text.naoCompartilhado}</Text>
    </View>
  </Pressable>;
}

type Aberta = AvaliacaoCompartilhada | 'carregando';

function ItensPersonal({ api, vinculoId, text, locale }: Props & { text: Texto; locale: string }) {
  const styles = makeStyles(useTheme());
  const [itens, setItens] = useState<ItemCompartilhado[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [abertas, setAbertas] = useState<Record<string, Aberta>>({});
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [erro, setErro] = useState<'acesso' | 'rede' | null>(null);
  const geracao = useRef(0);
  const conectado = useRef(false);
  const ativo = useRef(AppState.currentState === 'active');

  const limpar = useCallback((semConexao: boolean) => {
    geracao.current++; setItens(null); setCursor(null); setAbertas({}); setBusy(false); setOffline(semConexao);
  }, []);

  const consultar = useCallback(async (depoisDe?: string) => {
    if (!conectado.current || !ativo.current) { limpar(!conectado.current); return; }
    const atual = ++geracao.current;
    setBusy(true); setErro(null);
    if (!depoisDe) setAbertas({});
    try {
      const pagina = await api.listarItensCompartilhados(vinculoId, depoisDe);
      if (geracao.current !== atual) return;
      setItens((anteriores) => depoisDe && anteriores ? [...anteriores, ...pagina.itens] : pagina.itens);
      setCursor(pagina.proximoCursor); setOffline(false);
    } catch (falha) {
      if (geracao.current === atual) { setItens(null); setCursor(null); setAbertas({}); setErro(mudancaDeAcesso(falha) ? 'acesso' : 'rede'); }
    } finally { if (geracao.current === atual) setBusy(false); }
  }, [api, vinculoId, limpar]);

  useEffect(() => {
    let montado = true;
    const estado = (isConnected?: boolean, isInternetReachable?: boolean) => {
      conectado.current = isConnected === true && isInternetReachable !== false;
      if (!conectado.current) limpar(true);
      else if (montado && ativo.current) void consultar();
    };
    void Network.getNetworkStateAsync().then((rede) => { if (montado) estado(rede.isConnected, rede.isInternetReachable); })
      .catch(() => { if (montado) { conectado.current = false; limpar(true); } });
    const rede = Network.addNetworkStateListener((valor) => estado(valor.isConnected, valor.isInternetReachable));
    const app = AppState.addEventListener('change', (status) => {
      ativo.current = status === 'active';
      if (!ativo.current) limpar(false);
      else if (conectado.current) void consultar();
    });
    return () => { montado = false; rede.remove(); app.remove(); };
  }, [consultar, limpar]);

  async function alternarAvaliacao(id: string) {
    if (abertas[id]) { setAbertas(({ [id]: _fechada, ...resto }) => resto); return; }
    const atual = geracao.current;
    setAbertas((anteriores) => ({ ...anteriores, [id]: 'carregando' }));
    try {
      const avaliacao = await api.lerAvaliacaoCompartilhada(vinculoId, id);
      if (geracao.current === atual) setAbertas((anteriores) => anteriores[id] ? { ...anteriores, [id]: avaliacao } : anteriores);
    } catch (falha) {
      // Descartar é o caminho seguro em qualquer falha; a mensagem distingue perda de acesso de falha de rede.
      if (geracao.current === atual) { limpar(false); setErro(mudancaDeAcesso(falha) ? 'acesso' : 'rede'); }
    }
  }

  return <View style={styles.group}>
    {offline ? <Text accessibilityLiveRegion="assertive" style={styles.error}>{text.offline}</Text> : null}
    {erro ? <Text accessibilityRole="alert" style={styles.error}>{erro === 'acesso' ? text.erroAcesso : text.erro}</Text> : null}
    {busy ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{text.carregando}</Text> : null}
    {itens && !itens.length ? <Text style={styles.body}>{text.semItens}</Text> : null}
    {itens?.map((item) => item.tipo === 'avaliacao'
      ? <View key={`avaliacao:${item.id}`} style={styles.item}>
        <SecondaryButton label={`${abertas[item.id] ? text.fechar : text.abrir} · ${text.avaliacao} ${dataCivil(item.data!, locale)} · ${text.revisao} ${item.revisao}`}
          onPress={() => { void alternarAvaliacao(item.id); }} />
        {abertas[item.id] === 'carregando' ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{text.carregando}</Text> : null}
        {abertas[item.id] && abertas[item.id] !== 'carregando' ? <DadosAvaliacao avaliacao={abertas[item.id] as AvaliacaoCompartilhada} /> : null}
      </View>
      : <FotoProtegida key={`foto:${vinculoId}:${item.id}`} rotulo={`${text.fotoEm} ${new Date(item.concedidoEm).toLocaleDateString(locale)}`}
        carregar={async () => {
          try { return await api.abrirFotoCompartilhada(vinculoId, item.id); }
          catch (falha) { if (mudancaDeAcesso(falha)) { limpar(false); setErro('acesso'); } throw falha; }
        }} />)}
    {cursor ? <SecondaryButton disabled={busy} label={text.mais} onPress={() => { void consultar(cursor); }} /> : null}
    <SecondaryButton disabled={busy} label={text.atualizar} onPress={() => { void consultar(); }} />
  </View>;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    root: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardBorder, paddingTop: 12, gap: 8 },
    heading: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    group: { gap: 8 }, item: { gap: 6, padding: 10, borderRadius: 10, backgroundColor: c.cardAlt }, foto: { gap: 4, paddingLeft: 12 },
    body: { color: c.textPrimary, fontSize: 15 }, muted: { color: c.textSecondary, fontSize: 14 }, error: { color: c.error, fontSize: 15 },
    opcao: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
    opcaoTexto: { flex: 1, gap: 2 }, desabilitado: { opacity: 0.6 },
    caixa: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.textPrimary, alignItems: 'center', justifyContent: 'center' },
    caixaMarcada: { backgroundColor: c.textPrimary },
    marca: { color: c.cardAlt, fontSize: 16, fontWeight: '700' },
  });
}
