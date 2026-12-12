import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { type ConviteAcompanhamentoApi, ConviteAcompanhamentoApiError } from '../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { conviteText } from './translations';

type Estado = 'emailInvalido' | 'enviando' | 'enviado' | 'falha-entrega' | 'personal-indisponivel' | 'erro';

export function EnviarConviteNoPiloto({ api }: { api: Pick<ConviteAcompanhamentoApi, 'consultarPiloto' | 'enviar'> }) {
  const [acesso, setAcesso] = useState<boolean | 'erro'>(false);
  const text = conviteText[useLocale()];
  const styles = makeStyles(useTheme());

  useEffect(() => {
    let atual = true;
    void api.consultarPiloto().then(
      ({ acessoLiberado }) => { if (atual) setAcesso(acessoLiberado); },
      () => { if (atual) setAcesso('erro'); },
    );
    return () => { atual = false; };
  }, [api]);

  if (acesso === 'erro') return <Text accessibilityRole="alert" style={styles.message}>{text.erro}</Text>;
  return acesso ? <EnviarConviteForm api={api} /> : null;
}

export function EnviarConviteForm({ api }: { api: Pick<ConviteAcompanhamentoApi, 'enviar'> }) {
  const text = conviteText[useLocale()];
  const styles = makeStyles(useTheme());
  const [email, setEmail] = useState('');
  const [estado, setEstado] = useState<Estado>();
  const enviando = estado === 'enviando';

  const enviar = async () => {
    const endereco = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(endereco)) {
      setEstado('emailInvalido');
      return;
    }
    setEstado('enviando');
    try {
      const result = await api.enviar(endereco);
      setEstado(result.estado);
      if (result.estado === 'enviado') setEmail('');
    } catch (error) {
      setEstado(erroEnvio(error));
    }
  };

  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.title}>{text.convidar}</Text>
      <Text style={styles.message}>{text.envioAjuda}</Text>
      <Text style={styles.message}>{text.email}</Text>
      <TextInput
        accessibilityLabel={text.email}
        value={email}
        style={styles.input}
        onChangeText={(value) => { setEmail(value); setEstado(undefined); }}
        maxLength={254}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        editable={!enviando}
      />
      {estado ? <Text accessibilityLiveRegion="polite" style={styles.message}>{text[estado]}</Text> : null}
      <PrimaryButton label={text.enviar} disabled={enviando || !email.trim()} onPress={() => { void enviar(); }} />
    </View>
  );
}

function erroEnvio(error: unknown): Estado {
  if (error instanceof ConviteAcompanhamentoApiError) {
    if (error.status === 403) return 'personal-indisponivel';
    if (error.status === 400) return 'emailInvalido';
  }
  return 'erro';
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    form: { gap: 8, marginTop: 8 },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    message: { fontSize: 15, color: c.textSecondary },
    input: {
      minHeight: 48, color: c.inputText, backgroundColor: c.inputBg, borderColor: c.inputBorder,
      borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 16,
    },
  });
}
