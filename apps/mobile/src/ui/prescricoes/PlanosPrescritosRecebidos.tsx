import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import type { PlanoPrescritoDoAluno, PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { dataLocalIso } from '../../domain/plano/entities/EstruturaPlano';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';

import { CarregandoPrescricao, EntradaDoPersonal, FalhaPrescricao, PrescricaoModal, usePrescricaoUi, VazioPrescricao } from './PrescricaoUi';
import { ResumoDoPlanoPrescrito } from './PublicarPlanoPrescrito';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type AcoesPlanosPrescritos = Pick<PlanosPrescritos, 'recebidos' | 'usar' | 'carregarFichas' | 'voltarPara'>;

/** Hoje e a próxima segunda-feira (se hoje já não for segunda), como `AAAA-MM-DD` e `DD/MM`. */
export function iniciosPossiveis(hoje: Date): { data: string; rotulo: string; segunda: boolean }[] {
  const opcao = (dia: Date, segunda: boolean) => ({
    data: dataLocalIso(dia), segunda,
    rotulo: `${String(dia.getDate()).padStart(2, '0')}/${String(dia.getMonth() + 1).padStart(2, '0')}`,
  });
  const ateSegunda = (8 - hoje.getDay()) % 7;
  if (ateSegunda === 0) return [opcao(hoje, true)];
  return [opcao(hoje, false), opcao(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + ateSegunda), true)];
}

const fraseDaPosicao = (frase: string, { bloco, semana }: { bloco: string; semana: number }) =>
  frase.replace('{bloco}', () => bloco).replace('{semana}', String(semana));

export function PlanosPrescritosRecebidos({ api, hoje = () => new Date() }: { api: AcoesPlanosPrescritos; hoje?: () => Date }) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return <>
    <EntradaDoPersonal rotulo={texto.planosDoPersonal} descricao={texto.planosDoPersonalDica} onPress={() => setAberto(true)} />
    {aberto ? <PrescricaoModal titulo={texto.planosDoPersonal} topo="voltar" onClose={() => setAberto(false)}>
      <ListaDePlanos api={api} hoje={hoje} />
    </PrescricaoModal> : null}
  </>;
}

function ListaDePlanos({ api, hoje }: { api: AcoesPlanosPrescritos; hoje: () => Date }) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const consultar = useCallback(() => api.recebidos(), [api]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const emEnvio = useRef(false);
  const [confirmando, setConfirmando] = useState<string>();
  const [estado, setEstado] = useState<'enviando' | 'feito' | 'erro'>();
  const [continuouEm, setContinuouEm] = useState<PlanoPrescritoDoAluno['continuaEm']>();

  const executar = async (acao: () => Promise<void>, continuaEm?: PlanoPrescritoDoAluno['continuaEm']) => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    setEstado('enviando');
    setContinuouEm(undefined);
    try {
      await acao();
      setContinuouEm(continuaEm);
      setConfirmando(undefined);
      setEstado('feito');
      recarregar();
    } catch {
      setEstado('erro');
      // A situação pode ter mudado mesmo com a falha: a lista é lida de novo.
      recarregar();
    } finally {
      emEnvio.current = false;
    }
  };

  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  const { planos, guardados } = resultado.dados;
  const enviando = estado === 'enviando';
  const abrir = (chave: string) => { setEstado(undefined); setConfirmando(chave); };

  const acoes = (plano: PlanoPrescritoDoAluno) => {
    if (plano.situacao === 'em-uso') return <Text style={estilos.texto}>{texto.planoEmUso}</Text>;
    const { situacao, planoLocalId } = plano;
    if (confirmando !== plano.id) {
      const rotulo = situacao === 'guardado' ? texto.voltarAUsarPlano
        : situacao === 'atualizacao' ? texto.aplicarAtualizacaoDoPlano
          : situacao === 'sem-fichas' ? texto.carregarFichasDoPlano : texto.usarEstePlano;
      return <SecondaryButton disabled={enviando} onPress={() => abrir(plano.id)} label={`${rotulo} · ${plano.nome}`} />;
    }
    if (situacao === 'guardado' && planoLocalId) {
      return <>
        <Text style={estilos.texto}>{`${texto.avisoVoltarPlano} ${plano.nome}`}</Text>
        <PrimaryButton label={texto.confirmarVoltarPlano} disabled={enviando}
          onPress={() => { void executar(() => api.voltarPara(planoLocalId)); }} />
        <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={() => setConfirmando(undefined)} />
      </>;
    }
    if (situacao === 'sem-fichas') {
      return <>
        <Text style={estilos.texto}>{texto.avisoCarregarFichas}</Text>
        <PrimaryButton label={texto.carregarFichasDoPlano} disabled={enviando}
          onPress={() => { void executar(() => api.carregarFichas(plano)); }} />
        <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={() => setConfirmando(undefined)} />
      </>;
    }
    if (situacao === 'atualizacao') {
      return <>
        <Text style={estilos.texto}>{plano.continuaEm ? texto.avisoAtualizacaoComPosicao : texto.avisoAtualizacaoDoPlano}</Text>
        {plano.continuaEm ? <Text style={estilos.texto}>{fraseDaPosicao(texto.personalDefiniuPosicao, plano.continuaEm)}</Text> : null}
        <PrimaryButton label={texto.confirmarAtualizacaoDoPlano} disabled={enviando}
          onPress={() => { void executar(() => api.usar(plano, dataLocalIso(hoje())), plano.continuaEm); }} />
        <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={() => setConfirmando(undefined)} />
      </>;
    }
    return <>
      <Text style={estilos.texto}>{texto.avisoUsarPlano}</Text>
      {iniciosPossiveis(hoje()).map(({ data, rotulo, segunda }) => (
        <PrimaryButton key={data} disabled={enviando} label={`${segunda ? texto.comecarNaSegunda : texto.comecarHoje} · ${rotulo}`}
          onPress={() => { void executar(() => api.usar(plano, data)); }} />
      ))}
      <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={() => setConfirmando(undefined)} />
    </>;
  };

  return <>
    {enviando ? <CarregandoPrescricao /> : null}
    {estado === 'feito' ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.planoTrocado}</Text> : null}
    {estado === 'feito' && continuouEm ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{fraseDaPosicao(texto.personalDefiniuPosicao, continuouEm)}</Text> : null}
    {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroTrocarPlano}</Text> : null}
    {!planos.length ? <VazioPrescricao titulo={texto.nenhumPlanoRecebido} dica={texto.planosDoPersonalDica} /> : null}
    {planos.map((plano) => (
      <ContentCard key={plano.id}>
        <Text style={estilos.texto}>{`${texto.autor} · ${plano.nomePersonal}`}</Text>
        <ResumoDoPlanoPrescrito plano={plano} />
        <Text style={estilos.ajuda}>{texto.publicadoEm.replace('{data}', formatFullDate(plano.publicadoEm, locale))}</Text>
        {plano.situacao === 'atualizacao' ? <Text style={estilos.texto}>{texto.planoComAtualizacao}</Text> : null}
        {plano.situacao === 'sem-fichas' ? <Text style={estilos.texto}>{texto.planoSemFichas}</Text> : null}
        {plano.situacao === 'guardado' ? <Text style={estilos.texto}>{texto.planoGuardado}</Text> : null}
        {acoes(plano)}
      </ContentCard>
    ))}
    {guardados.length ? (
      <ContentCard>
        <Text accessibilityRole="header" style={estilos.titulo}>{texto.planosGuardados}</Text>
        <Text style={estilos.texto}>{texto.planosGuardadosDica}</Text>
        {guardados.map((plano) => {
          const chave = `guardado:${plano.id}`;
          const nome = plano.doPersonal ? `${plano.nome} · ${plano.doPersonal}` : plano.nome;
          return confirmando === chave ? (
            <View key={plano.id} style={estilos.grupo}>
              <Text style={estilos.texto}>{`${texto.avisoVoltarPlano} ${nome}`}</Text>
              <PrimaryButton label={texto.confirmarVoltarPlano} disabled={enviando}
                onPress={() => { void executar(() => api.voltarPara(plano.id)); }} />
              <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={() => setConfirmando(undefined)} />
            </View>
          ) : <SecondaryButton key={plano.id} disabled={enviando} label={`${texto.voltarAUsarPlano} · ${nome}`} onPress={() => abrir(chave)} />;
        })}
      </ContentCard>
    ) : null}
  </>;
}
