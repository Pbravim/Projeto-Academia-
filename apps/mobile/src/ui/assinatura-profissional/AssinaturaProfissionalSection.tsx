import type { AcessoAssinaturaProfissional, ConsultaAssinaturaProfissional } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { AssinaturaProfissionalApi } from '../../infrastructure/assinatura-profissional/AssinaturaProfissionalApi';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { transicaoPilotoText } from './transicaoPilotoText';
import { assinaturaText } from './translations';

export type AssinaturaProfissionalClient = Pick<AssinaturaProfissionalApi, 'consultar' | 'restaurar'>;
type Restauracao = 'restaurando' | 'restaurado' | 'nadaARestaurar' | 'erroRestaurar';

const temAcesso = ({ estado }: ConsultaAssinaturaProfissional) => estado === 'ativa' || estado === 'cancelada';

interface Props {
  api: AssinaturaProfissionalClient;
  /** Avisa o acesso que o servidor informou (ausente para quem nunca teve assinatura) a cada consulta ou restauração. */
  onAcesso?: (acesso: AcessoAssinaturaProfissional | undefined) => void;
  /** Avisa, a cada consulta ou restauração, se o acesso informado vem da transição do piloto para a oferta pública. */
  onTransicaoPiloto?: (emTransicao: boolean) => void;
  /** Avisa quando a consulta falha (`true`) e quando volta a responder (`false`): sem resposta, o acesso é desconhecido. */
  onFalha?: (falhou: boolean) => void;
}

/** Vigência, capacidade, blocos adicionais e acesso (tolerância ou consulta) da Assinatura profissional, sempre como o servidor os informa. */
export function AssinaturaProfissionalSection({ api, onAcesso, onTransicaoPiloto, onFalha }: Props) {
  const locale = useLocale();
  const text = assinaturaText[locale];
  const styles = makeStyles(useTheme());
  const [consulta, setConsulta] = useState<ConsultaAssinaturaProfissional | 'carregando' | 'erro'>('carregando');
  const [restauracao, setRestauracao] = useState<Restauracao>();

  // Cada montagem (e cada `api`) tem a sua geração: resposta de uma geração antiga é descartada,
  // tanto na consulta quanto na restauração.
  const geracao = useRef(0);
  const avisarAcesso = useRef(onAcesso);
  avisarAcesso.current = onAcesso;
  const avisarTransicao = useRef(onTransicaoPiloto);
  avisarTransicao.current = onTransicaoPiloto;
  const avisarFalha = useRef(onFalha);
  avisarFalha.current = onFalha;
  const receber = useCallback((resposta: ConsultaAssinaturaProfissional) => {
    setConsulta(resposta);
    avisarAcesso.current?.(resposta.acesso);
    avisarTransicao.current?.(resposta.transicaoPiloto === true);
    avisarFalha.current?.(false);
  }, []);

  const consultar = useCallback(async () => {
    const minha = geracao.current;
    setConsulta('carregando');
    try {
      const resposta = await api.consultar();
      if (geracao.current === minha) receber(resposta);
    } catch {
      if (geracao.current === minha) {
        setConsulta('erro');
        avisarFalha.current?.(true);
      }
    }
  }, [api, receber]);

  useEffect(() => {
    void consultar();
    return () => { geracao.current += 1; };
  }, [consultar]);

  const restaurar = async () => {
    const minha = geracao.current;
    setRestauracao('restaurando');
    try {
      const resposta = await api.restaurar();
      if (geracao.current !== minha) return;
      receber(resposta);
      setRestauracao(temAcesso(resposta) ? 'restaurado' : 'nadaARestaurar');
    } catch {
      if (geracao.current === minha) setRestauracao('erroRestaurar');
    }
  };

  if (consulta === 'carregando') return <Text style={styles.message}>{text.carregando}</Text>;
  if (consulta === 'erro') {
    return (
      <View style={styles.section}>
        <Text accessibilityRole="alert" style={styles.message}>{text.erro}</Text>
        <PrimaryButton label={text.tentar} onPress={() => { void consultar(); }} />
      </View>
    );
  }

  const { oferta } = consulta;
  const data = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const preco = (centavos: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: oferta.moeda }).format(centavos / 100);
  const periodo = text.periodo[oferta.periodicidade];
  // Participante do piloto que ainda não contratou: o aviso fala em contratar, não em renovar.
  const aviso = consulta.transicaoPiloto ? transicaoPilotoText[locale].aviso : text.aviso;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>{text.titulo}</Text>
      <Text style={styles.message}>{text.estado[consulta.estado]}</Text>
      {consulta.acesso && consulta.acesso !== 'vigente' && consulta.toleranciaFim ? (
        <Text accessibilityRole="alert" style={styles.warning}>{aviso[consulta.acesso](data(consulta.toleranciaFim))}</Text>
      ) : null}
      {consulta.vigenciaFim ? (
        <Text style={styles.message}>
          {temAcesso(consulta)
            ? text.vigencia(consulta.vigenciaInicio && data(consulta.vigenciaInicio), data(consulta.vigenciaFim))
            : text.expirouEm(data(consulta.vigenciaFim))}
        </Text>
      ) : null}
      {consulta.limiteAlunosAtivos != null ? (
        // `vinculosAtivos` inclui os vínculos em consulta pela redução (#111): eles não ocupam vaga ativa.
        <Text style={styles.message}>
          {text.capacidade(consulta.vinculosAtivos - (consulta.vinculosEmConsulta ?? 0), consulta.limiteAlunosAtivos)}
        </Text>
      ) : null}
      {consulta.vinculosEmConsulta ? <Text style={styles.message}>{text.vinculosEmConsulta(consulta.vinculosEmConsulta)}</Text> : null}
      {consulta.capacidadeTotal != null ? <Text style={styles.message}>{text.capacidadeTotal(consulta.capacidadeTotal)}</Text> : null}
      {consulta.blocosAdicionais != null ? <Text style={styles.message}>{text.blocosAdicionais(consulta.blocosAdicionais)}</Text> : null}
      <Text style={styles.offer}>{text.ofertaAssinatura(preco(oferta.assinatura.precoCentavos), periodo, oferta.assinatura.vagas)}</Text>
      <Text style={styles.offer}>{text.ofertaAdicional(preco(oferta.blocoAdicional.precoCentavos), periodo, oferta.blocoAdicional.vagas)}</Text>
      {restauracao ? <Text accessibilityLiveRegion="polite" style={styles.message}>{text[restauracao]}</Text> : null}
      <PrimaryButton label={text.restaurar} disabled={restauracao === 'restaurando'} onPress={() => { void restaurar(); }} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 8, marginTop: 8 },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    message: { fontSize: 15, color: c.textSecondary },
    warning: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    offer: { fontSize: 13, color: c.textMeta },
  });
}
