import type { PrescricaoRecebida } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';

import type { AuthSession } from '../../application/auth/AuthSession';
import { PrescricoesApiError } from '../../infrastructure/prescricoes/PrescricoesApi';
import type { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import type { SessaoPrescritaLocal } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { generateId } from '../../shared/utils/generateId';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate, formatTime } from '../shared/i18n/formatters';

import { CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, ResumoFicha, usePrescricaoUi } from './PrescricaoUi';
import { RegistrarSessaoPrescrita } from './RegistrarSessaoPrescrita';
import { useConsultaPrescricao } from './useConsultaPrescricao';

type Api = Pick<PrescricoesOffline, 'recebidas' | 'consultar' | 'historico' | 'iniciar' | 'concluir'> &
  Partial<Pick<PrescricoesOffline, 'acompanharSincronizacao'>>;
type Conta = Pick<AuthSession, 'email' | 'subscribe'> & Partial<Pick<AuthSession, 'accountId'>>;

export function PrescricoesRecebidas({ api, conta }: { api: Api; conta: Conta }) {
  const subscribe = useCallback((listener: () => void) => conta.subscribe(listener), [conta]);
  const contaId = useSyncExternalStore(subscribe, () => 'accountId' in conta ? conta.accountId : conta.email);
  return contaId ? <EntradaRecebidas key={contaId} api={api} /> : null;
}

function EntradaRecebidas({ api }: { api: Api }) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <SecondaryButton label={texto.recebidas} onPress={() => setAberto(true)} />
      {aberto ? (
        <PrescricaoModal titulo={texto.recebidas} onClose={() => setAberto(false)}>
          <ListaRecebidas api={api} />
        </PrescricaoModal>
      ) : null}
    </>
  );
}

function ListaRecebidas({ api }: { api: Api }) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.recebidas(), [api]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const [fichaId, setFichaId] = useState<string>();
  if (fichaId) {
    return (
      <>
        <SecondaryButton label={texto.voltarParaFichas} onPress={() => setFichaId(undefined)} />
        <DetalheRecebida api={api} id={fichaId} />
      </>
    );
  }
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  if (!resultado.dados.length) return <Text style={estilos.texto}>{texto.nenhumaFicha}</Text>;
  return resultado.dados.map((ficha) => (
    <SecondaryButton key={ficha.id} label={`${ficha.nome} · ${ficha.autor.nome}`} onPress={() => setFichaId(ficha.id)} />
  ));
}

function DetalheRecebida({ api, id }: { api: Api; id: string }) {
  const consultar = useCallback(async () => {
    const [ficha, historico] = await Promise.all([api.consultar(id), api.historico(id)]);
    return { ficha, historico };
  }, [api, id]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  return <SessoesDaFicha api={api} {...resultado.dados} recarregar={recarregar} />;
}

function SessoesDaFicha({ api, ficha, historico, recarregar }: {
  api: Api; ficha: PrescricaoRecebida; historico: SessaoPrescritaLocal[]; recarregar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [sessoes, setSessoes] = useState(historico);
  const [aberta, setAberta] = useState<SessaoPrescritaLocal>();
  const [estado, setEstado] = useState<'iniciando' | 'erro' | 'registrada'>();
  const requestId = useRef<string | undefined>(undefined);
  const iniciando = useRef(false);
  const ativas = sessoes.filter(({ concluidaEm }) => !concluidaEm);
  const emAndamento = ativas.find(({ sincronizacao }) => sincronizacao) ?? ativas[0];

  useEffect(() => api.acompanharSincronizacao?.((sessao) => {
    if (sessao.ficha.id !== ficha.id) return;
    setSessoes((itens) => itens.map((item) => item.id === sessao.id ? sessao : item));
    setAberta((atual) => atual?.id === sessao.id ? sessao : atual);
  }), [api, ficha.id]);

  const atualizar = (sessao: SessaoPrescritaLocal) => {
    setSessoes((itens) => [sessao, ...itens.filter(({ id }) => id !== sessao.id)]);
    setAberta(sessao);
  };

  const iniciar = async () => {
    if (iniciando.current) return;
    iniciando.current = true;
    requestId.current ??= generateId();
    setEstado('iniciando');
    try {
      atualizar(await api.iniciar(ficha.id, requestId.current));
      requestId.current = undefined;
      setEstado(undefined);
    } catch (erro) {
      if (erro instanceof PrescricoesApiError && erro.status === 409) recarregar();
      else setEstado('erro');
    } finally {
      iniciando.current = false;
    }
  };

  if (aberta) {
    return (
      <>
        <SecondaryButton label={texto.voltarParaFicha} onPress={() => { setAberta(undefined); setEstado(undefined); }} />
        {aberta.concluidaEm ? <SessaoRegistrada sessao={aberta} confirmacao={estado === 'registrada'} /> : (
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
      <ContentCard><ResumoFicha ficha={ficha} /></ContentCard>
      {emAndamento ? <PrimaryButton label={texto.retomar} onPress={() => setAberta(emAndamento)} /> : (
        <PrimaryButton label={estado === 'iniciando' ? texto.iniciando : texto.iniciar} disabled={estado === 'iniciando'}
          onPress={() => { void iniciar(); }} />
      )}
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erro}</Text> : null}
      <HistoricoPrescricao sessoes={sessoes} onAbrir={setAberta} />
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

function SessaoRegistrada({ sessao, confirmacao }: { sessao: SessaoPrescritaLocal; confirmacao: boolean }) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <ContentCard>
      {confirmacao || sessao.sincronizacao ? (
        <Text accessibilityLiveRegion="polite" style={estilos.texto}>
          {sessao.sincronizacao === 'erro' ? texto.erroSync : sessao.sincronizacao ? texto.pendente : texto.registrada}
        </Text>
      ) : null}
      <ResumoFicha ficha={sessao.ficha} />
      {sessao.ficha.exercicios.map(({ id, nome }) => {
        const series = sessao.registros.filter(({ exercicioId }) => exercicioId === id);
        if (!series.length) return null;
        return (
          <View key={id} style={estilos.grupo}>
            <Text accessibilityRole="header" style={estilos.titulo}>{nome}</Text>
            {series.map((serie, ordem) => (
              <Text key={ordem} style={estilos.texto}>
                {serie.duracaoSegundos === undefined ? `${texto.repeticoes} · ${serie.repeticoes}` : `${serie.duracaoSegundos} s`}
                {serie.cargaKg === undefined ? '' : ` · ${serie.cargaKg} kg`}
              </Text>
            ))}
          </View>
        );
      })}
    </ContentCard>
  );
}
