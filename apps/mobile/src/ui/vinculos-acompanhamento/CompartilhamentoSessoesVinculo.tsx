import type {
  ConfiguracaoCompartilhamentoSessoes, ConfiguracaoRetornoSessoes, PaginaSessoesCompartilhadas, PapelNoVinculo,
} from '@academia/contracts';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Network from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { acompanhamentoSomenteLeitura } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';
import type { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

const textos = {
  'pt-BR': {
    titulo: 'Compartilhar sessões por período',
    descricao: 'Inclui sessões concluídas de fichas recebidas que já foram sincronizadas. Sessões avulsas ficam fora.',
    inicio: 'Data inicial (inclusiva)', fim: 'Data final (inclusiva)', fuso: 'Fuso horário', conceder: 'Confirmar período',
    salvar: 'Atualizar período', revogar: 'Revogar acesso', confirmarRevogar: 'Confirmar revogação', cancelar: 'Cancelar',
    carregando: 'Consultando autorização…', processando: 'Salvando autorização…', semAutorizacao: 'Este vínculo não tem um período autorizado.', vazio: 'Nenhuma sessão concluída no período.',
    offline: 'Sem conexão. Os dados compartilhados foram removidos desta tela.', erro: 'Não foi possível consultar ou salvar. Tente novamente com conexão.',
    somenteLeitura: 'Este acompanhamento está somente para leitura no momento. Não é possível compartilhar um novo período.',
    erroAcesso: 'A autorização ou o vínculo não estão mais ativos. Os resultados foram removidos.', sessao: 'Concluída em', ficha: 'Ficha', atualizar: 'Atualizar lista', mais: 'Carregar mais',
    retorno: (n: number) => `Sessões de acompanhamentos anteriores autorizadas no aceite: ${n}`, retornoRevogado: 'As sessões anteriores não estão mais compartilhadas.',
    revogarRetorno: 'Revogar sessões anteriores', confirmarRevogarRetorno: 'Confirmar revogação das sessões anteriores',
  },
  en: {
    titulo: 'Share sessions for a period',
    descricao: 'Includes completed, synced sessions from received plans. Standalone workouts are not included.',
    inicio: 'Start date (inclusive)', fim: 'End date (inclusive)', fuso: 'Time zone', conceder: 'Confirm period',
    salvar: 'Update period', revogar: 'Revoke access', confirmarRevogar: 'Confirm revocation', cancelar: 'Cancel',
    carregando: 'Checking authorization…', processando: 'Saving authorization…', semAutorizacao: 'This relationship has no authorized period.', vazio: 'No completed sessions in this period.',
    offline: 'Offline. Shared data was cleared from this screen.', erro: 'Could not load or save. Try again while connected.',
    somenteLeitura: 'This coaching relationship is read-only right now. A new period cannot be shared.',
    erroAcesso: 'Authorization or relationship is no longer active. Results were cleared.', sessao: 'Completed', ficha: 'Plan', atualizar: 'Refresh list', mais: 'Load more',
    retorno: (n: number) => `Sessions from previous coaching authorized on acceptance: ${n}`, retornoRevogado: 'Previous sessions are no longer shared.',
    revogarRetorno: 'Revoke previous sessions', confirmarRevogarRetorno: 'Confirm revoking previous sessions',
  },
} as const;

interface Texto {
  titulo: string; descricao: string; inicio: string; fim: string; fuso: string; conceder: string; salvar: string;
  revogar: string; confirmarRevogar: string; cancelar: string; carregando: string; processando: string;
  semAutorizacao: string; vazio: string; offline: string; erro: string; somenteLeitura: string; erroAcesso: string; sessao: string;
  ficha: string; atualizar: string; mais: string; retorno: (n: number) => string; retornoRevogado: string;
  revogarRetorno: string; confirmarRevogarRetorno: string;
}
export type RetornoApi = Pick<VinculoAcompanhamentoApi, 'consultarRetorno' | 'revogarRetorno'>;

/** Cliente da revogação de retorno, quando o cliente de compartilhamento também o oferece. */
export function retornoApiDe(api: Partial<RetornoApi>): RetornoApi | undefined {
  return api.consultarRetorno && api.revogarRetorno ? api as RetornoApi : undefined;
}
type ShareApi = Pick<VinculoAcompanhamentoApi, 'consultarCompartilhamento' | 'concederCompartilhamento' | 'revogarCompartilhamento' | 'listarSessoesCompartilhadas'>;
interface Props { api: ShareApi; vinculoId: string; nome: string; papel: PapelNoVinculo; retornoApi?: RetornoApi }

function isoDate(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function today() { return isoDate(new Date()); }

function formatDate(value: string, locale: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(locale);
}

export function CompartilhamentoSessoesVinculo(props: Props) {
  const text = textos[useLocale() === 'pt-BR' ? 'pt-BR' : 'en'];
  const c = useTheme();
  const styles = makeStyles(c);
  return <View style={styles.root}>
    <Text accessibilityRole="header" style={styles.heading}>{text.titulo}</Text>
    {props.papel === 'aluno'
      ? <EditorAluno key={props.vinculoId} {...props} text={text} />
      : <ListaPersonal key={props.vinculoId} {...props} text={text} />}
    {props.papel === 'aluno' && props.retornoApi
      ? <RetornoAluno key={`retorno-${props.vinculoId}`} api={props.retornoApi} vinculoId={props.vinculoId} nome={props.nome} text={text} />
      : null}
  </View>;
}

type Estilos = ReturnType<typeof makeStyles>;

function EditorAluno({ api, vinculoId, nome, text }: Props & { text: Texto }) {
  const c = useTheme(); const styles = makeStyles(c); const locale = useLocale();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [inicio, setInicio] = useState(today()); const [fim, setFim] = useState(today());
  const [config, setConfig] = useState<ConfiguracaoCompartilhamentoSessoes | null>(null);
  const [loaded, setLoaded] = useState(false); const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<boolean | 'somenteLeitura'>(false); const [confirmar, setConfirmar] = useState(false);
  const generation = useRef(0);

  const consultar = useCallback(async () => {
    const atual = ++generation.current; setBusy(true); setErro(false);
    try { const result = await api.consultarCompartilhamento(vinculoId); if (generation.current === atual) { setConfig(result); if (result) { setInicio(result.inicio); setFim(result.fim); } setLoaded(true); } }
    catch { if (generation.current === atual) setErro(true); }
    finally { if (generation.current === atual) setBusy(false); }
  }, [api, vinculoId]);
  useEffect(() => { void consultar(); }, [consultar]);

  async function conceder() {
    setBusy(true); setErro(false);
    try { const saved = await api.concederCompartilhamento(vinculoId, { inicio, fim, fuso: zone }); setConfig(saved); }
    catch (falha) { setErro(acompanhamentoSomenteLeitura(falha) ? 'somenteLeitura' : true); }
    finally { setBusy(false); }
  }
  async function revogar() {
    setBusy(true); setErro(false);
    try { const result = await api.revogarCompartilhamento(vinculoId); setConfig(result); setConfirmar(false); }
    catch { setErro(true); }
    finally { setBusy(false); }
  }

  const vigente = Boolean(config && !config.revogadoEm);
  return <View style={styles.group}>
    <Text style={styles.body}>{nome} · {text.descricao}</Text>
    {busy ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{loaded ? text.processando : text.carregando}</Text> : null}
    <PeriodoConcedido config={config} locale={locale} text={text} styles={styles} />
    <CamposPeriodo {...{ inicio, fim, setInicio, setFim, busy, locale, zone, text, styles }} />
    {erro ? <Text accessibilityRole="alert" style={styles.error}>{erro === 'somenteLeitura' ? text.somenteLeitura : text.erro}</Text> : null}
    {/* Só para leitura: repetir não muda a resposta, então não há "atualizar" e conceder fica desabilitado; revogar segue disponível. */}
    {erro === true ? <SecondaryButton disabled={busy} label={text.atualizar} onPress={() => { void consultar(); }} /> : null}
    <SecondaryButton disabled={busy || !loaded || erro === 'somenteLeitura'} label={vigente ? text.salvar : text.conceder} onPress={() => { void conceder(); }} />
    {vigente ? <RevogarPeriodo {...{ nome, busy, confirmar, setConfirmar, text }} onRevogar={() => { void revogar(); }} /> : null}
  </View>;
}

/** Período salvo no servidor: revogado ou vigente, com o fuso em que foi concedido. */
function PeriodoConcedido({ config, locale, text, styles }: {
  config: ConfiguracaoCompartilhamentoSessoes | null; locale: string; text: Texto; styles: Estilos;
}) {
  if (!config) return null;
  if (config.revogadoEm) return <Text style={styles.muted}>{text.semAutorizacao}</Text>;
  return <Text style={styles.body}>{text.inicio}: {formatDate(config.inicio, locale)} · {text.fim}: {formatDate(config.fim, locale)} · {config.fuso}</Text>;
}

/** Datas inicial e final do período em edição, com o seletor nativo de data. */
function CamposPeriodo({ inicio, fim, setInicio, setFim, busy, locale, zone, text, styles }: {
  inicio: string; fim: string; setInicio: (value: string) => void; setFim: (value: string) => void;
  busy: boolean; locale: string; zone: string; text: Texto; styles: Estilos;
}) {
  const [campo, setCampo] = useState<'inicio' | 'fim' | null>(null);
  return <>
    <View style={styles.row}>
      <View style={styles.dateField}>
        <Text style={styles.muted}>{text.inicio}</Text>
        <SecondaryButton label={formatDate(inicio, locale)} disabled={busy} onPress={() => setCampo('inicio')} />
      </View>
      <View style={styles.dateField}>
        <Text style={styles.muted}>{text.fim}</Text>
        <SecondaryButton label={formatDate(fim, locale)} disabled={busy} onPress={() => setCampo('fim')} />
      </View>
    </View>
    <Text style={styles.muted}>{text.fuso}: {zone}</Text>
    {campo ? <DateTimePicker value={new Date(`${campo === 'inicio' ? inicio : fim}T12:00:00`)} mode="date" display={Platform.OS === 'ios' ? 'spinner' : 'default'} onChange={(_, date) => {
      setCampo(null); if (!date) return; const value = isoDate(date); if (campo === 'inicio') setInicio(value); else setFim(value);
    }} /> : null}
  </>;
}

/** Revogação do período vigente, com confirmação. */
function RevogarPeriodo({ nome, busy, confirmar, setConfirmar, text, onRevogar }: {
  nome: string; busy: boolean; confirmar: boolean; setConfirmar: (value: boolean) => void; text: Texto; onRevogar: () => void;
}) {
  const styles = makeStyles(useTheme());
  if (!confirmar) return <SecondaryButton disabled={busy} label={`${text.revogar} · ${nome}`} onPress={() => setConfirmar(true)} />;
  return <>
    <Text accessibilityLiveRegion="polite" style={styles.body}>{text.confirmarRevogar} · {nome}</Text>
    <SecondaryButton disabled={busy} label={text.cancelar} onPress={() => setConfirmar(false)} />
    <SecondaryButton disabled={busy} label={text.confirmarRevogar} onPress={onRevogar} />
  </>;
}

/** Autorização de retorno concedida no aceite: o aluno só pode consultá-la e revogá-la. */
function RetornoAluno({ api, vinculoId, nome, text }: { api: RetornoApi; vinculoId: string; nome: string; text: Texto }) {
  const c = useTheme(); const styles = makeStyles(c);
  const [retorno, setRetorno] = useState<ConfiguracaoRetornoSessoes | null>(null);
  const [busy, setBusy] = useState(false); const [erro, setErro] = useState(false); const [confirmar, setConfirmar] = useState(false);
  useEffect(() => {
    let ativo = true;
    api.consultarRetorno(vinculoId).then((result) => { if (ativo) setRetorno(result); }).catch(() => { if (ativo) setErro(true); });
    return () => { ativo = false; };
  }, [api, vinculoId]);
  async function revogar() {
    setBusy(true); setErro(false);
    try { setRetorno(await api.revogarRetorno(vinculoId)); setConfirmar(false); }
    catch { setErro(true); }
    finally { setBusy(false); }
  }
  if (!retorno && !erro) return null;
  return <View style={styles.group}>
    {retorno && !retorno.revogadoEm ? <Text style={styles.body}>{text.retorno(retorno.quantidade)}</Text> : null}
    {retorno?.revogadoEm ? <Text style={styles.muted}>{text.retornoRevogado}</Text> : null}
    {erro ? <Text accessibilityRole="alert" style={styles.error}>{text.erro}</Text> : null}
    {retorno && !retorno.revogadoEm ? (confirmar ? <>
      <SecondaryButton disabled={busy} label={text.cancelar} onPress={() => setConfirmar(false)} />
      <SecondaryButton disabled={busy} label={text.confirmarRevogarRetorno} onPress={() => { void revogar(); }} />
    </> : <SecondaryButton disabled={busy} label={`${text.revogarRetorno} · ${nome}`} onPress={() => setConfirmar(true)} />) : null}
  </View>;
}

function ListaPersonal({ api, vinculoId, text }: Props & { text: Texto }) {
  const c = useTheme(); const styles = makeStyles(c); const locale = useLocale();
  const [page, setPage] = useState<PaginaSessoesCompartilhadas | null>(null);
  const [busy, setBusy] = useState(false); const [offline, setOffline] = useState(false); const [erro, setErro] = useState(false);
  const generation = useRef(0); const connected = useRef(false); const appActive = useRef(AppState.currentState === 'active');

  const consultar = useCallback(async (cursor?: string, append = false) => {
    if (!connected.current || !appActive.current) {
      setPage(null);
      setBusy(false);
      setOffline(!connected.current);
      return;
    }
    const atual = ++generation.current; setBusy(true); setErro(false);
    try {
      const result = await api.listarSessoesCompartilhadas(vinculoId, cursor);
      if (generation.current !== atual) return;
      setPage((previous) => append && previous && result.autorizado
        ? { ...result, sessoes: [...previous.sessoes, ...result.sessoes] } : result);
      setOffline(false);
    } catch {
      if (generation.current === atual) { setPage(null); setErro(true); }
    } finally { if (generation.current === atual) setBusy(false); }
  }, [api, vinculoId]);

  useEffect(() => {
    let mounted = true;
    const clear = (isOffline: boolean) => { generation.current++; setPage(null); setBusy(false); setOffline(isOffline); setErro(false); };
    const state = (isConnected?: boolean, isInternetReachable?: boolean) => {
      const online = isConnected === true && isInternetReachable !== false;
      connected.current = online;
      if (!online) clear(true);
      else if (mounted) { setOffline(false); if (appActive.current) void consultar(); }
    };
    void Network.getNetworkStateAsync().then((network) => { if (mounted) state(network.isConnected, network.isInternetReachable); }).catch(() => {
      if (mounted) { connected.current = false; clear(true); }
    });
    const networkSub = Network.addNetworkStateListener((network) => state(network.isConnected, network.isInternetReachable));
    const appSub = AppState.addEventListener('change', (status) => {
      appActive.current = status === 'active';
      if (!appActive.current) clear(false);
      else if (connected.current) void consultar();
    });
    return () => { mounted = false; networkSub.remove(); appSub.remove(); };
  }, [consultar]);

  const limpa = () => { generation.current++; setPage(null); };
  return <View style={styles.group}>
    {offline ? <Text accessibilityLiveRegion="assertive" style={styles.error}>{text.offline}</Text> : null}
    {erro ? <Text accessibilityRole="alert" style={styles.error}>{text.erroAcesso}</Text> : null}
    {busy && !page ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{text.carregando}</Text> : null}
    {busy && page ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{text.carregando}</Text> : null}
    {page && !page.autorizado ? <Text style={styles.body}>{text.semAutorizacao}</Text> : null}
    {page?.autorizado ? <>
      <AutorizacoesVigentes page={page} text={text} />
      {!page.sessoes.length ? <Text style={styles.body}>{text.vazio}</Text> : page.sessoes.map((sessao) => <View key={sessao.id} style={styles.session}>
        <Text style={styles.body}>{text.ficha}: {sessao.nomeFicha}</Text>
        <Text style={styles.muted}>{text.sessao}: {new Date(sessao.concluidaEm).toLocaleString()}</Text>
        {sessao.exercicios.map((item) => <View key={item.exercicioId} style={styles.exercise}>
          <Text style={styles.body}>{item.nome}</Text>
          {sessao.registros.filter((registro) => registro.exercicioId === item.exercicioId).map((registro, index) => <Text key={`${item.exercicioId}-${index}`} style={styles.muted}>
            {[registro.repeticoes === null ? null : `${registro.repeticoes} reps`, registro.cargaKg === null ? null : `${formatNumber(registro.cargaKg, locale)} kg`,
              registro.duracaoSegundos === null ? null : `${registro.duracaoSegundos} s`].filter(Boolean).join(' · ')}
          </Text>)}
        </View>)}
      </View>)}
      {page.proximoCursor ? <SecondaryButton disabled={busy} label={text.mais} onPress={() => { void consultar(page.proximoCursor!, true); }} /> : null}
    </> : null}
    <SecondaryButton disabled={busy} label={text.atualizar} onPress={() => { limpa(); void consultar(); }} />
  </View>;
}

/** Fontes vigentes da página do personal: período escolhido e sessões anteriores do aceite. */
function AutorizacoesVigentes({ page, text }: { page: PaginaSessoesCompartilhadas; text: Texto }) {
  const styles = makeStyles(useTheme());
  const { periodo, retorno } = page;
  return <>
    {periodo && !periodo.revogadoEm
      ? <Text style={styles.body}>{text.inicio}: {periodo.inicio} · {text.fim}: {periodo.fim} · {periodo.fuso}</Text> : null}
    {retorno && !retorno.revogadoEm ? <Text style={styles.body}>{text.retorno(retorno.quantidade)}</Text> : null}
  </>;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    root: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardBorder, paddingTop: 12, gap: 8 },
    heading: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    group: { gap: 8 }, row: { flexDirection: 'row', gap: 8 }, dateField: { flex: 1, gap: 4 },
    body: { color: c.textPrimary, fontSize: 15 }, muted: { color: c.textSecondary, fontSize: 14 },
    error: { color: c.error, fontSize: 15 }, session: { padding: 10, gap: 6, borderRadius: 10, backgroundColor: c.cardAlt },
    exercise: { gap: 2 },
  });
}
