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
  enviar: (dados: EnviarPropostaPlanoSemanal) => Promise<unknown>;
}

export function ProporPlanoSemanal({ vinculoId, fichas, enviar }: Props) {
  const { texto, estilos } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  const [enviada, setEnviada] = useState(false);
  return aberto ? <EditorProposta vinculoId={vinculoId} fichas={fichas} enviar={enviar}
    cancelar={() => setAberto(false)} concluir={() => { setAberto(false); setEnviada(true); }} /> : (
    <>
      <SecondaryButton label={texto.proporPlano} onPress={() => { setEnviada(false); setAberto(true); }} />
      {enviada ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.propostaEnviada}</Text> : null}
    </>
  );
}

function EditorProposta({ vinculoId, fichas, enviar, cancelar, concluir }: Props & { cancelar: () => void; concluir: () => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const [plano, setPlano] = useState<Partial<Record<DiaSemana, string | null>>>({});
  const [dia, setDia] = useState<DiaSemana>();
  const [estado, setEstado] = useState<'enviando' | 'erro'>();
  const id = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);
  const fichasDisponiveis = fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);

  const escolher = (prescricaoId: string | null) => {
    if (!dia) return;
    setPlano((atual) => ({ ...atual, [dia]: prescricaoId }));
    setDia(undefined);
    setEstado(undefined);
    id.current = undefined;
  };

  const enviarSemana = async () => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    id.current ??= generateId();
    setEstado('enviando');
    try {
      await enviar({ id: id.current, vinculoId, dias: DIAS_SEMANA.map((item) => ({ dia: item, prescricaoId: plano[item] ?? null })) });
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
      <SecondaryButton label={texto.diaDescanso} onPress={() => escolher(null)} />
      {fichasDisponiveis.map((ficha) => <SecondaryButton key={ficha.id} label={ficha.nome} onPress={() => escolher(ficha.id)} />)}
      <SecondaryButton label={texto.voltar} onPress={() => setDia(undefined)} />
    </ContentCard>;
  }

  const enviando = estado === 'enviando';
  return <ContentCard>
    <Text accessibilityRole="header" style={estilos.titulo}>{texto.proporPlano}</Text>
    {DIAS_SEMANA.map((item) => {
      const nome = fichasDisponiveis.find((ficha) => ficha.id === plano[item])?.nome ?? texto.diaDescanso;
      return <SecondaryButton key={item} label={`${t(`treinos.plano.dia.${item}`)} · ${nome}`} disabled={enviando}
        onPress={() => setDia(item)} />;
    })}
    <PrimaryButton label={enviando ? texto.enviandoPlano : texto.enviarPlano} disabled={enviando} onPress={() => { void enviarSemana(); }} />
    {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroEnviarPlano}</Text> : null}
    <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={cancelar} />
  </ContentCard>;
}
