import type { DiaDaSemana } from '@academia/contracts';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import type { PropostasPlano } from '../../application/plano/PropostasPlano';
import { DiaPlanejadoIndisponivelError } from '../../domain/plano/repositories/PlanoSemanalRepository';
import { PrescricoesApiError } from '../../infrastructure/prescricoes/PrescricoesApi';
import { acompanhamentoSomenteLeitura } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale, useT } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';

import { CarregandoPrescricao, EntradaDoPersonal, FalhaPrescricao, PrescricaoModal, usePrescricaoUi, VazioPrescricao } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type AcoesPropostasPlano = Pick<PropostasPlano, 'recebidas' | 'aplicar'>;

export function PropostasPlanoRecebidas({ api }: { api: AcoesPropostasPlano }) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return <>
    <EntradaDoPersonal rotulo={texto.propostasPlano} descricao={texto.propostasPlanoDica} onPress={() => setAberto(true)} />
    {aberto ? <PrescricaoModal titulo={texto.propostasPlano} topo="voltar" onClose={() => setAberto(false)}>
      <ListaPropostas api={api} />
    </PrescricaoModal> : null}
  </>;
}

function ListaPropostas({ api }: { api: AcoesPropostasPlano }) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const locale = useLocale();
  const consultar = useCallback(() => api.recebidas(), [api]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const emEnvio = useRef(false);
  const [estado, setEstado] = useState<'enviando' | 'aplicado' | 'erro' | 'indisponivel' | 'somenteLeitura'>();
  const aplicar = async (id: string, dia: DiaDaSemana) => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    setEstado('enviando');
    try {
      await api.aplicar(id, dia);
      setEstado('aplicado');
    } catch (erro) {
      const indisponivel = erro instanceof DiaPlanejadoIndisponivelError || (erro instanceof PrescricoesApiError && erro.status === 409);
      setEstado(acompanhamentoSomenteLeitura(erro) ? 'somenteLeitura' : indisponivel ? 'indisponivel' : 'erro');
    } finally {
      emEnvio.current = false;
    }
  };
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  if (!resultado.dados.length) return <VazioPrescricao titulo={texto.nenhumaPropostaPlano} dica={texto.propostasPlanoDica} />;
  return <>
    <Text style={estilos.ajuda}>{texto.propostasPlanoDica}</Text>
    {estado === 'enviando' ? <CarregandoPrescricao /> : null}
    {estado === 'aplicado' ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.diaAplicado}</Text> : null}
    {/* Só para leitura: tentar de novo não muda a resposta, então o aviso vem sem o botão. */}
    {estado === 'somenteLeitura' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.acompanhamentoSomenteLeitura}</Text> : null}
    {estado === 'erro' || estado === 'indisponivel' ? <>
      <Text accessibilityRole="alert" style={estilos.erro}>{estado === 'indisponivel' ? texto.diaPropostoIndisponivel : texto.erroAplicarDia}</Text>
      <SecondaryButton label={texto.tentar} onPress={() => { setEstado(undefined); recarregar(); }} />
    </> : null}
    {resultado.dados.map((proposta) => <ContentCard key={proposta.id}>
      <View>
        <Text accessibilityRole="header" style={estilos.titulo}>{texto.propostasPlano}</Text>
        <Text style={estilos.ajuda}>
          {texto.enviadaEm.replace('{data}', formatFullDate(proposta.enviadaEm, locale))} {texto.enviadaPor} <Text>{proposta.nomePersonal}</Text>
        </Text>
      </View>
      {proposta.dias.map(({ dia, nome }) => <SecondaryButton key={dia} disabled={estado === 'enviando'}
        label={`${texto.aplicarDia} · ${t(`treinos.plano.dia.${dia}`)} · ${nome ?? texto.diaDescanso}`}
        onPress={() => { void aplicar(proposta.id, dia); }} />)}
    </ContentCard>)}
  </>;
}
