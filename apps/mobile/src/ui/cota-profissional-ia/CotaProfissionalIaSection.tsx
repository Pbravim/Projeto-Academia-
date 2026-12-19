import type { ConsultaCotaProfissionalIa } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { CotaProfissionalIaApi } from '../../infrastructure/cota-profissional-ia/CotaProfissionalIaApi';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { cotaIaText } from './translations';

export type CotaProfissionalIaClient = Pick<CotaProfissionalIaApi, 'consultar'>;

/** Saldo da Cota profissional de IA e a próxima renovação, sempre como o servidor os informa. */
export function CotaProfissionalIaSection({ api }: { api: CotaProfissionalIaClient }) {
  const locale = useLocale();
  const text = cotaIaText[locale];
  const styles = makeStyles(useTheme());
  const [consulta, setConsulta] = useState<ConsultaCotaProfissionalIa | 'carregando' | 'erro'>('carregando');

  // Cada montagem (e cada `api`) tem a sua geração: resposta de uma geração antiga é descartada.
  const geracao = useRef(0);

  const consultar = useCallback(async () => {
    const minha = geracao.current;
    setConsulta('carregando');
    try {
      const resposta = await api.consultar();
      if (geracao.current === minha) setConsulta(resposta);
    } catch {
      if (geracao.current === minha) setConsulta('erro');
    }
  }, [api]);

  useEffect(() => {
    void consultar();
    return () => { geracao.current += 1; };
  }, [consultar]);

  if (consulta === 'carregando') return <Text style={styles.message}>{text.carregando}</Text>;
  if (consulta === 'erro') {
    return (
      <View style={styles.section}>
        <Text accessibilityRole="alert" style={styles.message}>{text.erro}</Text>
        <PrimaryButton label={text.tentar} onPress={() => { void consultar(); }} />
      </View>
    );
  }

  const data = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const semAssinatura = consulta.recusa === 'sem-assinatura-vigente';

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>{text.titulo}</Text>
      {semAssinatura ? null : <Text style={styles.message}>{text.saldo(consulta.saldo, consulta.creditosPorPeriodo)}</Text>}
      {consulta.recusa ? <Text style={styles.message}>{text.recusa[consulta.recusa]}</Text> : null}
      {consulta.proximaRenovacao ? <Text style={styles.message}>{text.renovaEm(data(consulta.proximaRenovacao))}</Text> : null}
      {!consulta.proximaRenovacao && consulta.periodoFim ? <Text style={styles.message}>{text.valeAte(data(consulta.periodoFim))}</Text> : null}
      <Text style={styles.help}>{text.uso}</Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 8, marginTop: 8 },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    message: { fontSize: 15, color: c.textSecondary },
    help: { fontSize: 13, color: c.textMeta },
  });
}
