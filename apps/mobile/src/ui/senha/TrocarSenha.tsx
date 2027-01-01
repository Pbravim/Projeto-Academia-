import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { senhaNovaAceita } from '../../domain/conta/senha';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import type { AcoesDeSenha } from './acoesDeSenha';
import { Campo, SituacaoDoEnvio } from './Campo';
import { senhaText } from './translations';
import { useEnvioDeSenha } from './useEnvioDeSenha';

/** Trocar a senha de quem está conectado: este aparelho continua na conta, os outros saem. */
export function TrocarSenha({ trocar }: Pick<AcoesDeSenha, 'trocar'>) {
  const text = senhaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [aberto, setAberto] = useState(false);
  const [trocada, setTrocada] = useState(false);

  if (aberto) {
    return <Formulario trocar={trocar} onFechar={(sucesso) => { setTrocada(sucesso); setAberto(false); }} />;
  }
  return (
    <View style={styles.secao}>
      {trocada ? <Text accessibilityLiveRegion="polite" style={styles.mensagem}>{text.trocada}</Text> : null}
      <SecondaryButton label={text.trocar} onPress={() => { setTrocada(false); setAberto(true); }} />
    </View>
  );
}

function Formulario({ trocar, onFechar }: Pick<AcoesDeSenha, 'trocar'> & { onFechar: (sucesso: boolean) => void }) {
  const text = senhaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const { enviando, falha, enviar } = useEnvioDeSenha();
  const podeSalvar = !enviando && atual.length > 0 && senhaNovaAceita(nova);

  const salvar = async () => {
    if (podeSalvar && await enviar(() => trocar(atual, nova))) onFechar(true);
  };

  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.trocar}</Text>
      <Campo rotulo={text.senhaAtual} value={atual} onChangeText={setAtual} autoComplete="current-password" secureTextEntry editable={!enviando} />
      <Campo
        rotulo={text.senhaNova} apoio={text.regraSenha} value={nova} onChangeText={setNova}
        autoComplete="new-password" secureTextEntry editable={!enviando} onSubmitEditing={() => { void salvar(); }}
      />
      {/* A resposta pode ter se perdido depois de a API gravar a senha nova. */}
      <SituacaoDoEnvio enviando={enviando} falha={falha === 'semResposta' ? 'trocaSemResposta' : falha} />
      <PrimaryButton label={text.salvar} disabled={!podeSalvar} onPress={() => { void salvar(); }} />
      <SecondaryButton label={text.cancelar} disabled={enviando} onPress={() => onFechar(false)} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    secao: { gap: 10 },
    titulo: { fontSize: 18, fontWeight: '700', color: c.textPrimary },
    mensagem: { fontSize: 14, color: c.textSecondary },
  });
}
