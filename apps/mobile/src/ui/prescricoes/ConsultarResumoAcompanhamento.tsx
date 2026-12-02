import type { EvolucaoDeCarga, ResumoDoAcompanhamento } from '@academia/contracts';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { type AppLocale, useLocale } from '../shared/i18n';
import { formatFullDate, formatNumber, formatTime } from '../shared/i18n/formatters';

import { CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, usePrescricaoUi } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type ResumoAcompanhamentoClient = Pick<PrescricoesApi, 'resumoDoVinculo'>;
interface Props {
  api: ResumoAcompanhamentoClient;
  vinculoId: string;
  nome: string;
}

export function ConsultarResumoAcompanhamento({ api, vinculoId, nome }: Props) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <SecondaryButton label={`${texto.consultarResumo} · ${nome}`} onPress={() => setAberto(true)} />
      {aberto ? (
        <PrescricaoModal titulo={`${texto.resumo} · ${nome}`} onClose={() => setAberto(false)}>
          <ConsultaResumo api={api} vinculoId={vinculoId} />
        </PrescricaoModal>
      ) : null}
    </>
  );
}

function ConsultaResumo({ api, vinculoId }: Omit<Props, 'nome'>) {
  const { texto } = usePrescricaoUi();
  const consultar = useCallback(() => api.resumoDoVinculo(vinculoId), [api, vinculoId]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);

  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} mensagem={texto.erroResumo} />;
  return (
    <>
      <TotaisDoAcompanhamento resumo={resultado.dados} />
      <EvolucaoDasCargas evolucao={resultado.dados.evolucao} />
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

function EvolucaoDasCargas({ evolucao }: { evolucao: EvolucaoDeCarga[] }) {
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
        </ContentCard>
      ))}
    </>
  );
}

function dataDaSessao(concluidaEm: string, locale: AppLocale) {
  return `${formatFullDate(concluidaEm, locale)} · ${formatTime(concluidaEm, locale)}`;
}
