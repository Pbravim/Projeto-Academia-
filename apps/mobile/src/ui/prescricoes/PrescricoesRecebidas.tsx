import type { PrescricaoRecebida } from '@academia/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';

import type { AuthSession } from '../../application/auth/AuthSession';
import { SessaoJaAtivaError } from '../../application/sessoes/errors/SessaoJaAtivaError';
import { PrescricoesApiError } from '../../infrastructure/prescricoes/PrescricoesApi';
import type { DetalheLocalDaFicha, PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import type { SessaoPrescritaLocal } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { generateId } from '../../shared/utils/generateId';
import { exerciseNameLabel } from '../exercises/exerciseNameLabel';
import { AvisoPerguntaPendente, PerguntaPendenteContext } from '../sessao/perguntaPendente';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate, formatNumber, formatTime } from '../shared/i18n/formatters';

import { FichaComMidia } from './FichaComMidia';
import { CabecalhoDaFicha, CartaoDaFicha } from './FichaDoAluno';
import { novidadeDaFicha } from './fichaRecebida';
import { type AcoesPlanosPrescritos, PlanosPrescritosRecebidos } from './PlanosPrescritosRecebidos';
import {
  CarregandoPrescricao, EntradaDoPersonal, FalhaPrescricao, PrescricaoModal, usePrescricaoUi, VazioPrescricao,
} from './PrescricaoUi';
import { type AcoesPropostasPlano, PropostasPlanoRecebidas } from './PropostasPlanoRecebidas';
import { RegistrarSessaoPrescrita } from './RegistrarSessaoPrescrita';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type ApiDasFichas = Pick<PrescricoesOffline, 'recebidas' | 'consultar' | 'historico' | 'iniciar' | 'concluir'> &
  Partial<Pick<PrescricoesOffline, 'acompanharSincronizacao' | 'arquivar' | 'avisos' | 'acompanharAvisos' | 'lerAviso' | 'midia' | 'detalhesLocais'>>;
type Api = ApiDasFichas;
type Conta = Pick<AuthSession, 'email' | 'subscribe'> & Partial<Pick<AuthSession, 'accountId'>>;

/**
 * Executa a ficha na sessão normal do app (aba Sessão). Quando fornecido, é o
 * único caminho para iniciar: o formulário próprio desta tela deixa de abrir.
 */
export interface SessaoNormalDaFicha {
  /** Cria a sessão normal a partir da ficha. */
  iniciar(prescricaoId: string): Promise<unknown>;
  /** Id da sessão em andamento no app, se houver. */
  ativaId(): Promise<string | null>;
  /** Leva a pessoa à aba Sessão. */
  abrir(): void;
}
const SessaoNormalContext = createContext<SessaoNormalDaFicha | undefined>(undefined);

interface Props {
  api: Api;
  conta: Conta;
  sessaoNormal?: SessaoNormalDaFicha;
  propostas?: AcoesPropostasPlano;
  /** Planos em blocos publicados pelo personal (P3). */
  planos?: AcoesPlanosPrescritos;
  abertura?: { contaId: string; fichaId: string };
  consumirAbertura?: () => void;
  /** `false` para quem não tem nem teve personal: as entradas somem. */
  visivel?: boolean;
}

export function PrescricoesRecebidas({ api, conta, sessaoNormal, propostas, planos, abertura, consumirAbertura, visivel = true }: Props) {
  const subscribe = useCallback((listener: () => void) => conta.subscribe(listener), [conta]);
  const contaId = useSyncExternalStore(subscribe, () => 'accountId' in conta ? conta.accountId : conta.email);
  return contaId ? <EntradaRecebidas key={contaId} api={api} sessaoNormal={sessaoNormal} propostas={propostas} planos={planos} consumirAbertura={consumirAbertura} visivel={visivel}
    fichaSolicitada={abertura?.contaId === contaId ? abertura.fichaId : undefined} /> : null;
}

/** Fichas novas, com versão nova ou retiradas que o aluno ainda não abriu. */
export function useAvisosDasFichas(api: Api): PrescricaoRecebida[] {
  const [avisos, setAvisos] = useState<PrescricaoRecebida[]>([]);
  useEffect(() => {
    let montada = true;
    const atualizar = (fichas: PrescricaoRecebida[]) => { if (montada) setAvisos(fichas); };
    const cancelar = api.acompanharAvisos?.(atualizar);
    void api.avisos?.().then(atualizar, () => atualizar([]));
    return () => { montada = false; cancelar?.(); };
  }, [api]);
  return avisos;
}

/** A tela de fichas recebidas, aberta pela aba Treinos ou pelo cartão do personal. */
export function FichasRecebidasModal({ api, sessaoNormal, fichaInicial, onClose }: {
  api: Api; sessaoNormal?: SessaoNormalDaFicha; fichaInicial?: string; onClose: () => void;
}) {
  const { texto } = usePrescricaoUi();
  const [fichaId, setFichaId] = useState(fichaInicial);
  const [mostrarArquivadas, setMostrarArquivadas] = useState(false);
  // Quem chegou direto numa ficha (plano da semana, histórico) sai da janela; quem veio da lista volta para ela.
  const voltarParaLista = () => setFichaId(undefined);
  // Ir para a aba Sessão fecha esta janela: a sessão continua lá.
  const naSessao = sessaoNormal && { ...sessaoNormal, abrir: () => { onClose(); sessaoNormal.abrir(); } };
  const acoes = useRef(naSessao);
  useEffect(() => { acoes.current = naSessao; });
  const temSessaoNormal = Boolean(sessaoNormal);
  const estavel = useMemo<SessaoNormalDaFicha | undefined>(() => temSessaoNormal ? {
    iniciar: (id) => acoes.current!.iniciar(id), ativaId: () => acoes.current!.ativaId(), abrir: () => acoes.current!.abrir(),
  } : undefined, [temSessaoNormal]);
  return (
    <PrescricaoModal titulo={texto.recebidas} topo="voltar" onClose={onClose}
      onVoltar={fichaId && fichaId !== fichaInicial ? voltarParaLista : undefined}>
      <SessaoNormalContext.Provider value={estavel}>
        {fichaId ? <DetalheRecebida api={api} id={fichaId} /> : <ListaRecebidas api={api} abrir={setFichaId} mostrarArquivadas={mostrarArquivadas} setMostrarArquivadas={setMostrarArquivadas} />}
      </SessaoNormalContext.Provider>
    </PrescricaoModal>
  );
}

function EntradaRecebidas({ api, sessaoNormal, propostas, planos, fichaSolicitada, consumirAbertura, visivel }: {
  visivel: boolean; api: Api; sessaoNormal?: SessaoNormalDaFicha; propostas?: AcoesPropostasPlano; planos?: AcoesPlanosPrescritos; fichaSolicitada?: string; consumirAbertura?: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  const [fichaInicial, setFichaInicial] = useState<string>();
  const avisos = useAvisosDasFichas(api);
  useEffect(() => {
    if (!fichaSolicitada) return;
    setFichaInicial(fichaSolicitada);
    setAberto(true);
    consumirAbertura?.();
  }, [fichaSolicitada, consumirAbertura]);
  const abrir = (id?: string) => { setFichaInicial(id); setAberto(true); };
  return (
    <>
      {visivel || avisos.length ? (
        <ContentCard gap={8}>
          <Text accessibilityRole="header" style={estilos.titulo}>{texto.doPersonal}</Text>
          {avisos.map((ficha) => <SecondaryButton key={ficha.id}
            label={`${novidadeDaFicha(ficha, texto)} · ${ficha.nome}`}
            onPress={() => abrir(ficha.id)} />)}
          <EntradaDoPersonal rotulo={texto.recebidas} descricao={texto.recebidasDica} onPress={() => abrir()} />
          {propostas ? <PropostasPlanoRecebidas api={propostas} /> : null}
          {planos ? <PlanosPrescritosRecebidos api={planos} /> : null}
        </ContentCard>
      ) : null}
      {aberto ? <FichasRecebidasModal api={api} sessaoNormal={sessaoNormal} fichaInicial={fichaInicial} onClose={() => setAberto(false)} /> : null}
    </>
  );
}

function ListaRecebidas({ api, abrir, mostrarArquivadas, setMostrarArquivadas }: {
  api: Api; abrir: (id: string) => void; mostrarArquivadas: boolean; setMostrarArquivadas: (mostrar: boolean) => void;
}) {
  const { texto } = usePrescricaoUi();
  const consultar = useCallback(async () => {
    const fichas = await api.recebidas();
    return { fichas, locais: await detalhesLocais(api, fichas) };
  }, [api]);
  const avisos = useAvisosDasFichas(api);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  const { fichas, locais } = resultado.dados;
  if (!fichas.length) return <VazioPrescricao titulo={texto.nenhumaFicha} dica={texto.nenhumaFichaDica} />;
  const inativas = fichas.filter((ficha) => ficha.arquivada || ficha.retiradaEm);
  const lista = mostrarArquivadas ? inativas : fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);
  return (
    <>
      {inativas.length ? <SecondaryButton label={mostrarArquivadas ? texto.fichasAtivas : texto.fichasInativas}
        onPress={() => setMostrarArquivadas(!mostrarArquivadas)} /> : null}
      {!lista.length ? <VazioPrescricao titulo={texto.nenhumaFichaAtiva} dica={texto.nenhumaFichaDica} /> : null}
      {lista.map((ficha) => <CartaoDaFicha key={ficha.id} ficha={ficha} local={locais[ficha.id]}
        naoLida={avisos.some(({ id }) => id === ficha.id)} onPress={() => abrir(ficha.id)} />)}
    </>
  );
}

/** Enfeite da ficha: sem ele a tela continua inteira, então a falha não aparece. */
const detalhesLocais = async (api: Api, fichas: PrescricaoRecebida[]): Promise<Record<string, DetalheLocalDaFicha>> =>
  await api.detalhesLocais?.(fichas).catch(() => undefined) ?? {};

function DetalheRecebida({ api, id }: { api: Api; id: string }) {
  const consultar = useCallback(async () => {
    const [ficha, historico] = await Promise.all([api.consultar(id), api.historico(id)]);
    // Lidos antes de a tela marcar a ficha como vista.
    const [avisos, locais] = await Promise.all([api.avisos?.().catch(() => []), detalhesLocais(api, [ficha])]);
    return { ficha, historico, local: locais[id], naoLida: Boolean(avisos?.some((aviso) => aviso.id === id)) };
  }, [api, id]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  return <SessoesDaFicha api={api} {...resultado.dados} recarregar={recarregar} />;
}

function SessoesDaFicha({ api, ficha, historico, local, naoLida, recarregar }: {
  api: Api; ficha: PrescricaoRecebida; historico: SessaoPrescritaLocal[]; local?: DetalheLocalDaFicha; naoLida: boolean; recarregar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [sessoes, setSessoes] = useState(historico);
  const [aberta, setAberta] = useState<SessaoPrescritaLocal>();
  const [estado, setEstado] = useState<'iniciando' | 'erro' | 'registrada' | 'sessaoAtiva'>();
  const sessaoNormal = useContext(SessaoNormalContext);
  const temPerguntaPendente = useContext(PerguntaPendenteContext);
  const [avisarPergunta, setAvisarPergunta] = useState(false);
  const [ativaNoAppId, setAtivaNoAppId] = useState<string | null>(null);
  useEffect(() => {
    let montada = true;
    void sessaoNormal?.ativaId().then((id) => { if (montada) setAtivaNoAppId(id); }, () => {});
    return () => { montada = false; };
  }, [sessaoNormal]);
  const [fichaAtual, setFichaAtual] = useState(ficha);
  const [novidade, setNovidade] = useState(naoLida);
  const requestId = useRef<string | undefined>(undefined);
  const iniciando = useRef(false);
  const ativas = sessoes.filter(({ concluidaEm }) => !concluidaEm);
  const emAndamento = ativas.find(({ sincronizacao }) => sincronizacao) ?? ativas[0];

  useEffect(() => api.acompanharSincronizacao?.((sessao) => {
    if (sessao.ficha.id !== ficha.id) return;
    setSessoes((itens) => itens.map((item) => item.id === sessao.id ? sessao : item));
    setAberta((atual) => atual?.id === sessao.id ? sessao : atual);
  }), [api, ficha.id]);
  useEffect(() => api.acompanharAvisos?.((avisos) => {
    const atualizada = avisos.find((aviso) => aviso.id === ficha.id);
    if (!atualizada) return;
    setFichaAtual(atualizada);
    setNovidade(true);
  }), [api, ficha.id]);
  const mostrandoFicha = !aberta;
  useEffect(() => {
    if (mostrandoFicha) void api.lerAviso?.(fichaAtual).catch(() => {});
  }, [api, fichaAtual, mostrandoFicha]);

  const atualizar = (sessao: SessaoPrescritaLocal) => {
    setSessoes((itens) => [sessao, ...itens.filter(({ id }) => id !== sessao.id)]);
    setAberta(sessao);
  };

  const iniciar = async (semPerguntar = false) => {
    if (iniciando.current) return;
    if (sessaoNormal && !semPerguntar && temPerguntaPendente()) { setAvisarPergunta(true); return; }
    iniciando.current = true;
    requestId.current ??= generateId();
    setEstado('iniciando');
    try {
      if (sessaoNormal) {
        await sessaoNormal.iniciar(ficha.id);
        setEstado(undefined);
        sessaoNormal.abrir();
        return;
      }
      atualizar(await api.iniciar(ficha.id, requestId.current));
      requestId.current = undefined;
      setEstado(undefined);
    } catch (erro) {
      if (erro instanceof SessaoJaAtivaError) setEstado('sessaoAtiva');
      else if (erro instanceof PrescricoesApiError && erro.status === 409) recarregar();
      else setEstado('erro');
    } finally {
      iniciando.current = false;
    }
  };

  if (aberta) {
    return (
      <>
        <SecondaryButton label={texto.voltarParaFicha} onPress={() => { setAberta(undefined); setEstado(undefined); }} />
        {aberta.concluidaEm ? <SessaoRegistrada api={api} sessao={aberta} confirmacao={estado === 'registrada'} /> : (
          <RegistrarSessaoPrescrita api={api} sessao={aberta} onConcluida={(sessao) => {
            atualizar(sessao);
            setEstado('registrada');
          }} />
        )}
      </>
    );
  }

  return (
    <>
      <CabecalhoDaFicha ficha={fichaAtual} local={local} />
      <AvisoDaFicha ficha={fichaAtual} novidade={novidade} />
      {sessaoNormal && ativas.some(({ id }) => id === ativaNoAppId)
        ? <PrimaryButton label={texto.continuarNaSessao} onPress={() => sessaoNormal.abrir()} />
        : emAndamento && !sessaoNormal ? <PrimaryButton label={texto.retomar} onPress={() => setAberta(emAndamento)} /> :
        fichaAtual.arquivada || fichaAtual.retiradaEm ? null : (
        <PrimaryButton label={estado === 'iniciando' ? texto.iniciando : texto.iniciar} disabled={estado === 'iniciando'}
          onPress={() => { void iniciar(); }} />
      )}
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erro}</Text> : null}
      {estado === 'sessaoAtiva' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.sessaoJaAtiva}</Text> : null}
      {avisarPergunta ? (
        <AvisoPerguntaPendente
          onResponder={() => { setAvisarPergunta(false); sessaoNormal?.abrir(); }}
          onComecar={() => { setAvisarPergunta(false); void iniciar(true); }}
        />
      ) : null}
      <FichaComMidia itens ficha={fichaAtual} api={api} />
      <HistoricoPrescricao sessoes={sessoes} onAbrir={setAberta} />
      <ArquivarFicha api={api} ficha={fichaAtual} alterar={setFichaAtual} />
    </>
  );
}

function AvisoDaFicha({ ficha, novidade }: { ficha: PrescricaoRecebida; novidade: boolean }) {
  const { texto, estilos } = usePrescricaoUi();
  const aviso = ficha.retiradaEm ? texto.avisoRetirada : ficha.arquivada ? texto.fichaArquivada
    : novidade && ficha.versao > 1 ? texto.avisoAtualizacao : '';
  return aviso ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{aviso}</Text> : null;
}

function ArquivarFicha({ api, ficha, alterar }: { api: Api; ficha: PrescricaoRecebida; alterar: (ficha: PrescricaoRecebida) => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const [estado, setEstado] = useState<'salvando' | 'erro'>();
  const arquivar = api.arquivar;
  const alternar = async () => {
    if (!arquivar) return;
    setEstado('salvando');
    try {
      alterar(await arquivar.call(api, ficha.id, !ficha.arquivada));
      setEstado(undefined);
    } catch {
      setEstado('erro');
    }
  };
  if (ficha.retiradaEm || !arquivar) return null;
  return (
    <>
      <SecondaryButton label={ficha.arquivada ? texto.restaurarFicha : texto.arquivarFicha}
        disabled={estado === 'salvando'} onPress={() => { void alternar(); }} />
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroAlterarFicha}</Text> : null}
    </>
  );
}

function HistoricoPrescricao({ sessoes, onAbrir }: {
  sessoes: SessaoPrescritaLocal[]; onAbrir: (sessao: SessaoPrescritaLocal) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const concluidas = sessoes.filter(({ concluidaEm }) => concluidaEm);
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.historico}</Text>
      {!concluidas.length ? <Text style={estilos.texto}>{texto.semSessoes}</Text> : null}
      {concluidas.map((sessao) => {
        const data = `${formatFullDate(sessao.iniciadaEm, locale)} ${formatTime(sessao.iniciadaEm, locale)}`;
        const estado = sessao.sincronizacao === 'erro' ? texto.erroSyncCurto : texto.pendenteCurto;
        const sufixo = sessao.sincronizacao ? ` · ${estado}` : '';
        return <SecondaryButton key={sessao.id} onPress={() => onAbrir(sessao)}
          label={`${data} · ${texto.versao} ${sessao.ficha.versao}${sufixo}`} />;
      })}
    </View>
  );
}

function SessaoRegistrada({ api, sessao, confirmacao }: { api: Api; sessao: SessaoPrescritaLocal; confirmacao: boolean }) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  return (
    <ContentCard>
      {confirmacao || sessao.sincronizacao ? (
        <Text accessibilityLiveRegion="polite" style={estilos.texto}>
          {sessao.sincronizacao === 'erro' ? texto.erroSync : sessao.sincronizacao ? texto.pendente : texto.registrada}
        </Text>
      ) : null}
      <FichaComMidia ficha={sessao.ficha} api={api} />
      {sessao.ficha.exercicios.map(({ id, nome }) => {
        const series = sessao.registros.filter(({ exercicioId }) => exercicioId === id);
        if (!series.length) return null;
        return (
          <View key={id} style={estilos.grupo}>
            <Text accessibilityRole="header" style={estilos.titulo}>{exerciseNameLabel(nome)}</Text>
            {series.map((serie, ordem) => (
              <Text key={ordem} style={estilos.texto}>
                {serie.duracaoSegundos === undefined ? `${texto.repeticoes} · ${serie.repeticoes}` : `${serie.duracaoSegundos} s`}
                {serie.cargaKg === undefined ? '' : ` · ${formatNumber(serie.cargaKg, locale)} kg`}
              </Text>
            ))}
          </View>
        );
      })}
    </ContentCard>
  );
}
