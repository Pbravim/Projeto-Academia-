import type { EvolucaoDeCarga, PecaDivulgacao, ResumoDoAcompanhamento } from '@academia/contracts';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { type PrescricoesApi, vinculoEmConsulta } from '../../infrastructure/prescricoes/PrescricoesApi';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { type AppLocale, useLocale } from '../shared/i18n';
import { formatFullDate, formatNumber, formatTime } from '../shared/i18n/formatters';
import type { Suspensao } from '../shared/suspensao';

import type { PecasDivulgacaoClient } from './PecasDivulgacaoAcompanhamento';
import { CampoPrescricao, CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, usePrescricaoUi } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type ResumoAcompanhamentoClient = Pick<PrescricoesApi, 'resumoDoVinculo'>;
interface Props {
  api: ResumoAcompanhamentoClient;
  vinculoId: string;
  nome: string;
  pecasDivulgacao?: PecasDivulgacaoClient;
  /** Assinatura do personal em Modo de consulta: o resumo segue legível, mas criar peça fica suspenso. */
  suspenso?: Suspensao;
}

export function ConsultarResumoAcompanhamento({ api, vinculoId, nome, pecasDivulgacao, suspenso }: Props) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <SecondaryButton label={`${texto.consultarResumo} · ${nome}`} onPress={() => setAberto(true)} />
      {aberto ? (
        <PrescricaoModal titulo={`${texto.resumo} · ${nome}`} onClose={() => setAberto(false)}>
          <ConsultaResumo api={api} vinculoId={vinculoId} pecasDivulgacao={pecasDivulgacao} suspenso={suspenso} />
        </PrescricaoModal>
      ) : null}
    </>
  );
}

function ConsultaResumo({ api, vinculoId, pecasDivulgacao, suspenso }: Omit<Props, 'nome'>) {
  const { texto } = usePrescricaoUi();
  const consultar = useCallback(() => api.resumoDoVinculo(vinculoId), [api, vinculoId]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);

  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} mensagem={texto.erroResumo} />;
  return (
    <>
      <TotaisDoAcompanhamento resumo={resultado.dados} />
      <EvolucaoDasCargas evolucao={resultado.dados.evolucao} vinculoId={vinculoId} pecasDivulgacao={pecasDivulgacao} suspenso={suspenso} />
      <SecondaryButton label={texto.atualizarResumo} onPress={recarregar} />
    </>
  );
}

function TotaisDoAcompanhamento({ resumo }: { resumo: ResumoDoAcompanhamento }) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const { treinosPrevistos, treinosRealizados, ultimaSessao } = resumo;
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.treinosPrevistos}</Text>
      <Text style={estilos.texto}>{treinosPrevistos === null ? texto.semProposta : formatNumber(treinosPrevistos, locale)}</Text>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.treinosRealizados}</Text>
      <Text style={estilos.texto}>{formatNumber(treinosRealizados, locale)}</Text>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.ultimaSessao}</Text>
      {ultimaSessao ? (
        <>
          <Text style={estilos.texto}>{ultimaSessao.nomeFicha}</Text>
          <Text style={estilos.texto}>{dataDaSessao(ultimaSessao.concluidaEm, locale)}</Text>
        </>
      ) : <Text style={estilos.texto}>{texto.semSessoesConcluidas}</Text>}
    </ContentCard>
  );
}

function EvolucaoDasCargas({ evolucao, vinculoId, pecasDivulgacao, suspenso }: {
  evolucao: EvolucaoDeCarga[]; vinculoId: string; pecasDivulgacao?: PecasDivulgacaoClient; suspenso?: Suspensao;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.evolucaoCargas}</Text>
      <Text style={estilos.texto}>{evolucao.length ? texto.cargaMaximaPorSessao : texto.semCargas}</Text>
      {evolucao.map(({ exercicioId, nome, cargas }) => (
        <ContentCard key={exercicioId}>
          <Text accessibilityRole="header" style={estilos.titulo}>{nome}</Text>
          {cargas.map(({ sessaoId, concluidaEm, cargaMaximaKg }) => (
            <Text key={sessaoId} style={estilos.texto}>
              {`${dataDaSessao(concluidaEm, locale)} · ${formatNumber(cargaMaximaKg, locale)} kg`}
            </Text>
          ))}
          {pecasDivulgacao ? <CriarPeca api={pecasDivulgacao} vinculoId={vinculoId} exercicioId={exercicioId} nome={nome} cargas={cargas} suspenso={suspenso} /> : null}
        </ContentCard>
      ))}
    </>
  );
}

function CriarPeca({ api, vinculoId, exercicioId, nome, cargas, suspenso }: {
  api: PecasDivulgacaoClient; vinculoId: string; exercicioId: string; nome: string;
  cargas: EvolucaoDeCarga['cargas']; suspenso?: Suspensao;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const [inicio, setInicio] = useState(cargas[0]?.concluidaEm.slice(0, 10) ?? '');
  const [fim, setFim] = useState(cargas[cargas.length - 1]?.concluidaEm.slice(0, 10) ?? '');
  const [canais, setCanais] = useState('');
  const [tituloDivulgacao, setTituloDivulgacao] = useState('');
  const [peca, setPeca] = useState<PecaDivulgacao | null>(null);
  const [erro, setErro] = useState<boolean | 'vinculo'>(false);
  const [enviando, setEnviando] = useState(false);
  async function enviar() {
    setErro(false); setEnviando(true);
    try {
      setPeca(await api.criarPecaDivulgacao({ vinculoId, exercicioId, inicio, fim, canais: canais.split(',').map((canal) => canal.trim()).filter(Boolean), tituloDivulgacao: tituloDivulgacao.trim() || undefined }));
    } catch (falha) { setErro(vinculoEmConsulta(falha) ? 'vinculo' : true); }
    finally { setEnviando(false); }
  }
  return <View style={estilos.grupo}>
    <Text accessibilityRole="header" style={estilos.titulo}>{texto.comporPeca}</Text>
    <Text style={estilos.texto}>{texto.exercicioDaPeca}: {nome}</Text>
    <CampoPrescricao label={texto.periodoInicio} accessibilityHint={texto.dataIso} value={inicio} onChangeText={setInicio} maxLength={10} />
    <CampoPrescricao label={texto.periodoFim} accessibilityHint={texto.dataIso} value={fim} onChangeText={setFim} maxLength={10} />
    <CampoPrescricao label={texto.tituloSeguroOpcional} value={tituloDivulgacao} onChangeText={setTituloDivulgacao} maxLength={80} />
    <CampoPrescricao label={texto.canaisPropostos} accessibilityHint={texto.canaisDica} value={canais} onChangeText={setCanais} />
    <SecondaryButton disabled={enviando || Boolean(suspenso)} label={enviando ? texto.enviando : texto.criarPeca} onPress={() => { void enviar(); }} />
    {suspenso ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto[suspenso === 'vinculo-em-consulta' ? 'pecaSuspensaVinculo' : 'pecaSuspensaAssinatura']}</Text> : null}
    {erro === 'vinculo' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroVinculoEmConsulta}</Text> : null}
    {erro === true ? <FalhaPrescricao repetir={() => { void enviar(); }} mensagem={texto.erroCriarPeca} /> : null}
    {peca ? <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.previaPeca}: {peca.snapshot.exercicio}</Text>
      <Text style={estilos.texto}>{peca.snapshot.inicio} – {peca.snapshot.fim}</Text>
      {peca.canais.map(({ nome: canal }) => <Text key={canal} style={estilos.texto}>{texto.canalAguardando}: {canal}</Text>)}
      {peca.snapshot.cargas.map(({ data, cargaMaximaKg }, i) => <Text key={`${data}-${i}`} style={estilos.texto}>{data} · {formatNumber(cargaMaximaKg, locale)} kg</Text>)}
    </ContentCard> : null}
  </View>;
}

function dataDaSessao(concluidaEm: string, locale: AppLocale) {
  return `${formatFullDate(concluidaEm, locale)} · ${formatTime(concluidaEm, locale)}`;
}
