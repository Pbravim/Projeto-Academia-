import type {
  EnviarPropostaPlanoSemanal, ExercicioDePrescricao, FichaPropostaIa, GeracaoTreinoIaConcluida, PrescricaoRecebida,
} from '@academia/contracts';
import { type ReactNode, useState } from 'react';
import { Text, View } from 'react-native';

import type { DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { usePrescricaoUi } from '../prescricoes/PrescricaoUi';
import { ProporPlanoSemanal } from '../prescricoes/ProporPlanoSemanal';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { type AppLocale, useLocale, useT } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';

import { geracaoIaText } from './geracaoIaText';

/** Editor de prescrição já ligado ao vínculo: abre com o rascunho e avisa quando o personal publica. */
export type EditorDaProposta = (rascunho: FichaPropostaIa, aoPublicar: (ficha: PrescricaoRecebida) => void) => ReactNode;

type Situacao = { estado: 'publicada'; ficha: PrescricaoRecebida } | { estado: 'descartada' };

interface Props {
  geracao: GeracaoTreinoIaConcluida;
  editor: EditorDaProposta;
  enviarPlano: (dados: EnviarPropostaPlanoSemanal) => Promise<unknown>;
}

/**
 * Revisão da proposta da IA. Cada ficha só é publicada pelo editor de prescrição, depois de o
 * personal revisar e editar; o plano semanal só pode ser enviado com as fichas já publicadas.
 */
export function PropostaTreinoIa({ geracao, editor, enviarPlano }: Props) {
  const locale = useLocale();
  const texto = geracaoIaText[locale];
  const { estilos } = usePrescricaoUi();
  const [situacoes, setSituacoes] = useState<Record<number, Situacao>>({});
  const [revisando, setRevisando] = useState<number>();
  const { fichas, plano, resumo } = geracao.proposta;

  if (revisando !== undefined) {
    return (
      <>
        <SecondaryButton label={texto.fecharRevisao} onPress={() => setRevisando(undefined)} />
        {editor(fichas[revisando], (ficha) => {
          setSituacoes((atual) => ({ ...atual, [revisando]: { estado: 'publicada', ficha } }));
          setRevisando(undefined);
        })}
      </>
    );
  }

  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.propostaTitulo}</Text>
      <Text style={estilos.texto}>{texto.propostaAviso}</Text>
      <Text style={estilos.texto}>{texto.creditoUsado}</Text>
      {resumo ? <Text style={estilos.texto}>{resumo}</Text> : null}
      {fichas.map((ficha, posicao) => {
        const situacao = situacoes[posicao];
        return (
          <ContentCard key={`${geracao.id}-${posicao}`}>
            <Text accessibilityRole="header" style={estilos.titulo}>{situacao?.estado === 'publicada' ? situacao.ficha.nome : ficha.nome}</Text>
            {situacao ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto[situacao.estado]}</Text> : (
              <>
                {ficha.exercicios.map((exercicio) => <Text key={exercicio.id} style={estilos.texto}>{linhaDoExercicio(exercicio, locale)}</Text>)}
                <SecondaryButton label={`${texto.revisar} · ${ficha.nome}`} onPress={() => setRevisando(posicao)} />
                <SecondaryButton label={`${texto.descartar} · ${ficha.nome}`}
                  onPress={() => setSituacoes((atual) => ({ ...atual, [posicao]: { estado: 'descartada' } }))} />
              </>
            )}
          </ContentCard>
        );
      })}
      {plano ? <PlanoProposto geracao={geracao} situacoes={situacoes} enviarPlano={enviarPlano} /> : null}
    </>
  );
}

function linhaDoExercicio({ nome, recomendacao }: ExercicioDePrescricao, locale: AppLocale): string {
  const { series, repeticoes, cargaKg, duracaoSegundos } = recomendacao ?? {};
  const volume = [series, repeticoes ?? (duracaoSegundos === undefined ? undefined : `${duracaoSegundos} s`)].filter((valor) => valor !== undefined).join(' × ');
  return [nome, volume, cargaKg === undefined ? '' : `${formatNumber(cargaKg, locale)} kg`].filter(Boolean).join(' · ');
}

function PlanoProposto({ geracao, situacoes, enviarPlano }: Pick<Props, 'geracao' | 'enviarPlano'> & { situacoes: Record<number, Situacao> }) {
  const texto = geracaoIaText[useLocale()];
  const t = useT();
  const { estilos } = usePrescricaoUi();
  const { fichas, plano = [] } = geracao.proposta;
  const publicada = (posicao: number | null) => {
    const situacao = posicao === null ? undefined : situacoes[posicao];
    return situacao?.estado === 'publicada' ? situacao.ficha : undefined;
  };
  const publicadas = fichas.flatMap((_, posicao) => publicada(posicao) ?? []);
  const pendente = fichas.some((_, posicao) => !situacoes[posicao]);

  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.planoTitulo}</Text>
      {plano.map(({ dia, ficha }) => (
        <Text key={dia} style={estilos.texto}>
          {`${t(`treinos.plano.dia.${dia}`)} · ${ficha === null ? texto.descanso : publicada(ficha)?.nome ?? fichas[ficha].nome}`}
        </Text>
      ))}
      {pendente ? <Text style={estilos.texto}>{texto.planoPendente}</Text> : null}
      {!pendente && !publicadas.length ? <Text style={estilos.texto}>{texto.planoSemFichas}</Text> : null}
      {/* Dia de ficha descartada vira descanso; o personal ainda edita o plano antes de enviar. */}
      {!pendente && publicadas.length ? <ProporPlanoSemanal vinculoId={geracao.vinculoId} fichas={publicadas} enviar={enviarPlano} iniciarAberto
        planoInicial={Object.fromEntries(plano.map(({ dia, ficha }) => [dia, publicada(ficha)?.id ?? null])) as Record<DiaSemana, string | null>} /> : null}
    </View>
  );
}
