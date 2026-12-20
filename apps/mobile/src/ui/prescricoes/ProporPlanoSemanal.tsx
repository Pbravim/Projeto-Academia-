import type { EnviarPropostaPlanoSemanal, PrescricaoRecebida } from '@academia/contracts';
import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { DIAS_SEMANA, type DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { generateId } from '../../shared/utils/generateId';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';

import { usePrescricaoUi } from './PrescricaoUi';

interface Props {
  vinculoId: string;
  fichas: PrescricaoRecebida[];
  substituiPrescricaoId?: string;
  enviar: (dados: EnviarPropostaPlanoSemanal) => Promise<unknown>;
  /** Plano já preenchido (a proposta da IA, #135): o personal ainda revisa cada dia antes de enviar. */
  planoInicial?: Partial<Record<DiaSemana, string | null>>;
  iniciarAberto?: boolean;
}

export function ProporPlanoSemanal(props: Props) {
  const { texto, estilos } = usePrescricaoUi();
  const [aberto, setAberto] = useState(Boolean(props.iniciarAberto));
  const [enviada, setEnviada] = useState(false);
  return aberto ? <EditorProposta {...props}
    cancelar={() => setAberto(false)} concluir={() => { setAberto(false); setEnviada(true); }} /> : (
    <>
      <SecondaryButton label={props.substituiPrescricaoId ? texto.proporSubstituta : texto.proporPlano}
        onPress={() => { setEnviada(false); setAberto(true); }} />
      {enviada ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.propostaEnviada}</Text> : null}
    </>
  );
}

function EditorProposta({ vinculoId, fichas, substituiPrescricaoId, enviar, planoInicial, cancelar, concluir }: Props & { cancelar: () => void; concluir: () => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const [plano, setPlano] = useState<Partial<Record<DiaSemana, string | null>>>(planoInicial ?? {});
  const [dia, setDia] = useState<DiaSemana>();
  const [estado, setEstado] = useState<'enviando' | 'erro'>();
  const id = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);
  const fichasDisponiveis = fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);
  const diasPropostos = montarDiasPropostos(plano, substituiPrescricaoId);

  const escolher = (prescricaoId: string | null) => {
    if (!dia) return;
    setPlano((atual) => ({ ...(substituiPrescricaoId ? {} : atual), [dia]: prescricaoId }));
    setDia(undefined);
    setEstado(undefined);
    id.current = undefined;
  };

  const enviarProposta = async () => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    id.current ??= generateId();
    setEstado('enviando');
    try {
      await enviar({ id: id.current, vinculoId, dias: diasPropostos, ...(substituiPrescricaoId ? { substituiPrescricaoId } : {}) });
      concluir();
    } catch {
      setEstado('erro');
    } finally {
      emEnvio.current = false;
    }
  };

  if (dia) {
    return <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{t(`treinos.plano.dia.${dia}`)}</Text>
      {substituiPrescricaoId ? null : <SecondaryButton label={texto.diaDescanso} onPress={() => escolher(null)} />}
      {substituiPrescricaoId && !fichasDisponiveis.length ? <Text style={estilos.texto}>{texto.nenhumaOutraFicha}</Text> : null}
      {fichasDisponiveis.map((ficha) => <SecondaryButton key={ficha.id} label={ficha.nome} onPress={() => escolher(ficha.id)} />)}
      <SecondaryButton label={texto.voltar} onPress={() => setDia(undefined)} />
    </ContentCard>;
  }

  const enviando = estado === 'enviando';
  return <ContentCard>
    <Text accessibilityRole="header" style={estilos.titulo}>{substituiPrescricaoId ? texto.proporSubstituta : texto.proporPlano}</Text>
    {DIAS_SEMANA.map((item) => {
      const nome = fichasDisponiveis.find((ficha) => ficha.id === plano[item])?.nome ?? (substituiPrescricaoId ? '' : texto.diaDescanso);
      return <SecondaryButton key={item} label={[t(`treinos.plano.dia.${item}`), nome].filter(Boolean).join(' · ')} disabled={enviando}
        onPress={() => setDia(item)} />;
    })}
    <PrimaryButton label={enviando ? texto.enviandoPlano : substituiPrescricaoId ? texto.enviarSubstituicao : texto.enviarPlano}
      disabled={enviando || !diasPropostos.length} onPress={() => { void enviarProposta(); }} />
    {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroEnviarPlano}</Text> : null}
    <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={cancelar} />
  </ContentCard>;
}

function montarDiasPropostos(plano: Partial<Record<DiaSemana, string | null>>, substituiPrescricaoId?: string) {
  return DIAS_SEMANA.map((dia) => ({ dia, prescricaoId: plano[dia] ?? null }))
    .filter(({ prescricaoId }) => !substituiPrescricaoId || prescricaoId !== null);
}
