import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';

import { DangerButton } from '../shared/components/DangerButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { vinculoText } from './translations';

type Encerrar = (registro: RegistroVinculoAcompanhamento) => Promise<void>;

/**
 * Encerrar fica numa seção só dela, no fim dos vínculos: no cartão de cada um, logo abaixo da conversa, um aviso que
 * surgisse acima empurrava o botão para debaixo do dedo.
 */
export function EncerrarVinculos({ vinculos, onEncerrar }: { vinculos: RegistroVinculoAcompanhamento[]; onEncerrar: Encerrar }) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  const [encerrados, setEncerrados] = useState<string[]>([]);
  const ativos = vinculos.filter(({ estado }) => estado === 'ativo');
  const recentes = vinculos.filter(({ id, estado }) => estado === 'encerrado' && encerrados.includes(id));
  if (!ativos.length && !recentes.length) return null;

  const encerrar: Encerrar = async (registro) => {
    await onEncerrar(registro);
    setEncerrados((ids) => [...ids, registro.id]);
  };
  return (
    <View testID="encerrar-vinculos" style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.encerrar}</Text>
      {recentes.map(({ id, nome }) => <Text key={id} style={styles.texto}>{`${text.encerrado} · ${nome || text.semNome}`}</Text>)}
      {ativos.map((registro) => <EncerrarVinculo key={registro.id} registro={registro} onEncerrar={encerrar} />)}
    </View>
  );
}

function EncerrarVinculo({ registro, onEncerrar }: { registro: RegistroVinculoAcompanhamento; onEncerrar: Encerrar }) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  const [estado, setEstado] = useState<'fechado' | 'confirmar' | 'enviando' | 'erro'>('fechado');
  const efeito = text[registro.papel === 'aluno' ? 'efeitoAluno' : 'efeitoPersonal'];
  const nome = registro.nome || text.semNome;

  async function encerrar() {
    setEstado('enviando');
    try {
      await onEncerrar(registro);
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text.encerrado);
    } catch {
      setEstado('erro');
    }
  }

  if (estado === 'fechado') {
    return <DangerButton label={`${text.encerrar} · ${nome}`} onPress={() => {
      setEstado('confirmar');
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(efeito);
    }} />;
  }
  const enviando = estado === 'enviando';
  return (
    <View style={styles.confirmacao}>
      <Text style={styles.nome}>{nome}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.texto}>{enviando ? text.encerrando : efeito}</Text>
      {estado === 'erro' ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{text.erroEncerrar}</Text>
      ) : null}
      {/* "Manter" ocupa o lugar do botão recém-tocado: um segundo toque sem querer não encerra. */}
      <SecondaryButton label={text.cancelar} disabled={enviando} onPress={() => setEstado('fechado')} />
      <DangerButton label={text.confirmar} disabled={enviando} onPress={() => { void encerrar(); }} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    secao: { gap: 12, marginTop: 8, paddingTop: 20, borderTopWidth: 1, borderTopColor: c.cardBorder },
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    nome: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 15, lineHeight: 22 },
    erro: { color: c.error, fontSize: 15, fontWeight: '600' },
    confirmacao: { gap: 12 },
  });
}
