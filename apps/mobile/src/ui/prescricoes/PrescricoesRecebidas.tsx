import type { PrescricaoRecebida, SessaoPrescritaRecebida } from '@academia/contracts';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';

import type { AuthSession } from '../../application/auth/AuthSession';
import { type PrescricoesApi, PrescricoesApiError } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate, formatTime } from '../shared/i18n/formatters';

import { CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, ResumoFicha, usePrescricaoUi } from './PrescricaoUi';
import { RegistrarSessaoPrescrita } from './RegistrarSessaoPrescrita';
import { useConsultaPrescricao } from './useConsultaPrescricao';

type Api = Pick<PrescricoesApi, 'recebidas' | 'consultar' | 'historico' | 'iniciar' | 'concluir'>;
type Conta = Pick<AuthSession, 'email' | 'subscribe'>;

export function PrescricoesRecebidas({ api, conta }: { api: Api; conta: Conta }) {
  const subscribe = useCallback((listener: () => void) => conta.subscribe(listener), [conta]);
  const email = useSyncExternalStore(subscribe, () => conta.email);
  return email ? <EntradaRecebidas key={email} api={api} /> : null;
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
  api: Api; ficha: PrescricaoRecebida; historico: SessaoPrescritaRecebida[]; recarregar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [sessoes, setSessoes] = useState(historico);
  const [aberta, setAberta] = useState<SessaoPrescritaRecebida>();
  const [estado, setEstado] = useState<'iniciando' | 'erro' | 'registrada'>();
  const requestId = useRef<string | undefined>(undefined);
  const iniciando = useRef(false);
  const emAndamento = sessoes.find(({ concluidaEm }) => !concluidaEm);

  const atualizar = (sessao: SessaoPrescritaRecebida) => {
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
  sessoes: SessaoPrescritaRecebida[]; onAbrir: (sessao: SessaoPrescritaRecebida) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const concluidas = sessoes.filter(({ concluidaEm }) => concluidaEm);
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.historico}</Text>
      {!concluidas.length ? <Text style={estilos.texto}>{texto.semSessoes}</Text> : null}
      {concluidas.map((sessao) => (
        <SecondaryButton key={sessao.id} onPress={() => onAbrir(sessao)}
          label={`${formatFullDate(sessao.iniciadaEm, locale)} ${formatTime(sessao.iniciadaEm, locale)} · ${texto.versao} ${sessao.ficha.versao}`} />
      ))}
    </View>
  );
}

function SessaoRegistrada({ sessao, confirmacao }: { sessao: SessaoPrescritaRecebida; confirmacao: boolean }) {
  const { texto, estilos } = usePrescricaoUi();
  return (
    <ContentCard>
      {confirmacao ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.registrada}</Text> : null}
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
