import type { PrescricaoRecebida, PropostaPlanoSemanalRecebida } from '@academia/contracts';
import { useCallback, useRef, useState } from 'react';
import { Text } from 'react-native';

import type { PropostasPlano } from '../../application/plano/PropostasPlano';
import type { DiaSemana } from '../../domain/plano/entities/DiaSemana';
import type { TreinoPrimitives } from '../../domain/treinos/entities/Treino';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';

import { CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, usePrescricaoUi } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export interface AcoesSubstituicaoPlano {
  propostas: Pick<PropostasPlano, 'aplicar' | 'recebidas' | 'escolherSubstituta'>;
  fichas: () => Promise<PrescricaoRecebida[]>;
  porTreinoLocal: (dia: DiaSemana, originalId: string, treinoId: string) => Promise<void>;
}

interface Props {
  dia: DiaSemana;
  fichaOriginal: { id: string; nome: string | null };
  treinosLocais: TreinoPrimitives[];
  acoes: AcoesSubstituicaoPlano;
  onClose: () => void;
}

export function SubstituirFichaPlanejada({ dia, fichaOriginal, treinosLocais, acoes, onClose }: Props) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const consultarPropostas = useCallback(() => acoes.propostas.recebidas(true), [acoes]);
  const fichas = useConsultaPrescricao(acoes.fichas);
  const propostas = useConsultaPrescricao(consultarPropostas);
  const [estado, setEstado] = useState<'salvando' | 'erro'>();
  const salvando = useRef(false);

  const salvar = async (acao: () => Promise<void>) => {
    if (salvando.current) return;
    salvando.current = true;
    setEstado('salvando');
    try {
      await acao();
      onClose();
    } catch {
      setEstado('erro');
      fichas.recarregar();
      propostas.recarregar();
    } finally {
      salvando.current = false;
    }
  };
  const escolher = (ficha: PrescricaoRecebida | null) => {
    void salvar(() => acoes.propostas.escolherSubstituta(dia, fichaOriginal.id, ficha));
  };
  const disponiveis = fichas.resultado.estado === 'pronto' ? fichas.resultado.dados.filter((ficha) =>
    !ficha.arquivada && !ficha.retiradaEm && ficha.id !== fichaOriginal.id) : [];
  const sugestoes = propostas.resultado.estado === 'pronto' ? sugestoesDoDia(propostas.resultado.dados, fichaOriginal.id, dia) : [];
  const desabilitado = estado === 'salvando';

  return <PrescricaoModal titulo={`${texto.substituirFicha} · ${t(`treinos.plano.dia.${dia}`)}`} onClose={onClose}>
    <Text style={estilos.texto}>{[fichaOriginal.nome, t('treinos.plano.aguardandoSubstituicao')].filter(Boolean).join(' · ')}</Text>
    {desabilitado ? <CarregandoPrescricao /> : null}
    {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroAplicarDia}</Text> : null}
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.sugestaoSubstituta}</Text>
      <EstadoDasOpcoes estado={propostas.resultado.estado} repetir={propostas.recarregar}
        vazio={sugestoes.length ? undefined : texto.nenhumaSugestaoSubstituta} />
      {sugestoes.map((proposta) => <SecondaryButton key={proposta.id} disabled={desabilitado}
        label={`${texto.confirmarSubstituta} · ${proposta.nome} · ${proposta.nomePersonal}`}
        onPress={() => { void salvar(() => acoes.propostas.aplicar(proposta.id, dia)); }} />)}
    </ContentCard>
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.escolherOutraFicha}</Text>
      <EstadoDasOpcoes estado={fichas.resultado.estado} repetir={fichas.recarregar}
        vazio={disponiveis.length ? undefined : texto.nenhumaOutraFicha} />
      {disponiveis.map((ficha) => <SecondaryButton key={ficha.id} disabled={desabilitado}
        label={`${ficha.nome} · ${ficha.autor.nome}`} onPress={() => escolher(ficha)} />)}
    </ContentCard>
    {treinosLocais.length ? <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.escolherFichaPropria}</Text>
      {treinosLocais.map((treino) => <SecondaryButton key={treino.id} disabled={desabilitado} label={treino.name}
        onPress={() => { void salvar(() => acoes.porTreinoLocal(dia, fichaOriginal.id, treino.id)); }} />)}
    </ContentCard> : null}
    <SecondaryButton label={texto.marcarDescanso} disabled={desabilitado} onPress={() => escolher(null)} />
  </PrescricaoModal>;
}

function sugestoesDoDia(propostas: PropostaPlanoSemanalRecebida[], fichaId: string, dia: DiaSemana) {
  return propostas.filter((proposta) => proposta.substituiPrescricaoId === fichaId).flatMap(({ id, nomePersonal, dias }) => {
    const nome = dias.find((item) => item.dia === dia)?.nome;
    return nome ? [{ id, nomePersonal, nome }] : [];
  });
}

function EstadoDasOpcoes({ estado, repetir, vazio }: { estado: 'carregando' | 'erro' | 'pronto'; repetir: () => void; vazio?: string }) {
  const { estilos } = usePrescricaoUi();
  if (estado === 'carregando') return <CarregandoPrescricao />;
  if (estado === 'erro') return <FalhaPrescricao repetir={repetir} />;
  return vazio ? <Text style={estilos.texto}>{vazio}</Text> : null;
}
