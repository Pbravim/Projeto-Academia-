import type { HistoricoConversaAcompanhamento } from '@academia/contracts';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatShortDate } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { ConversaAcompanhamento } from './ConversaAcompanhamento';
import { chatText } from './translations';
import type { ChatClient } from './useConversaAcompanhamento';

export function HistoricosPreservados({ api }: { api: ChatClient }) {
  const locale = useLocale();
  const text = chatText[locale];
  const c = useTheme();
  const styles = StyleSheet.create({ lista: { gap: 8 }, texto: { color: c.textPrimary, fontSize: 15 } });
  const [historicos, setHistoricos] = useState<HistoricoConversaAcompanhamento[]>([]);
  const [estado, setEstado] = useState<'fechado' | 'carregando' | 'consultado' | 'falhou'>('fechado');

  async function consultar() {
    setEstado('carregando');
    try {
      setHistoricos(await api.historicos());
      setEstado('consultado');
    } catch {
      setEstado('falhou');
    }
  }

  return (
    <View style={styles.lista}>
      <SecondaryButton label={estado === 'carregando' ? text.carregar : text.preservadas} disabled={estado === 'carregando'} onPress={() => { void consultar(); }} />
      {estado === 'falhou' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroHistoricos}</Text> : null}
      {estado === 'consultado' && !historicos.length ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.semHistoricos}</Text> : null}
      {estado === 'consultado' && historicos.map((item) => (
        <ConversaAcompanhamento
          key={item.vinculoId} id={item.vinculoId} api={api} papel="aluno" historico
          nome={`${item.nomePersonal || text.semNome} · ${text.inicio} ${formatShortDate(item.iniciadoEm, locale)}`}
        />
      ))}
    </View>
  );
}
