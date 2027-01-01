import { useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';

import { RecuperarSenha } from '../../senha/RecuperarSenha';
import { senhaText } from '../../senha/translations';
import { PrimaryButton } from '../../shared/components/PrimaryButton';
import { SecondaryButton } from '../../shared/components/SecondaryButton';
import { useLocale, useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { useBackupSync } from '../hooks/useBackupSync';

type Conta = ReturnType<typeof useBackupSync>;
type Props = Pick<Conta, 'busy' | 'status' | 'login' | 'register'> & Partial<Pick<Conta, 'senha'>>;

export function ContaAccessForm({ busy, status, login, register, senha }: Props) {
  const t = useT();
  const textoSenha = senhaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [recuperando, setRecuperando] = useState(false);
  const [redefinida, setRedefinida] = useState(false);
  const registering = mode === 'register';
  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;
  const label = t(registering ? 'perfil.backup.criarConta' : 'perfil.backup.entrar');

  const submit = () => {
    if (!canSubmit) return;
    setRedefinida(false);
    if (registering) void register(email, password, name);
    else void login(email, password);
  };

  if (senha && recuperando) {
    return (
      <RecuperarSenha
        emailInicial={email}
        acoes={senha}
        onVoltar={() => setRecuperando(false)}
        onRedefinida={(conta) => {
          setEmail(conta);
          setPassword('');
          setRedefinida(true);
          setRecuperando(false);
        }}
      />
    );
  }

  return (
    <>
      {redefinida ? <Text accessibilityLiveRegion="polite" style={styles.label}>{textoSenha.redefinida}</Text> : null}
      {registering ? (
        <>
          <Text style={styles.label}>{t('perfil.backup.nomePlaceholder')}</Text>
          <TextInput
            accessibilityLabel={t('perfil.backup.nomePlaceholder')}
            style={styles.input}
            value={name}
            onChangeText={setName}
            autoComplete="name"
            editable={!busy}
          />
        </>
      ) : null}
      <Text style={styles.label}>{t('perfil.backup.emailPlaceholder')}</Text>
      <TextInput
        accessibilityLabel={t('perfil.backup.emailPlaceholder')}
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
      />
      <Text style={styles.label}>{t('perfil.backup.senhaPlaceholder')}</Text>
      <TextInput
        accessibilityLabel={t('perfil.backup.senhaPlaceholder')}
        style={styles.input}
        value={password}
        onChangeText={setPassword}
        autoComplete={registering ? 'new-password' : 'current-password'}
        secureTextEntry
        editable={!busy}
        onSubmitEditing={submit}
      />
      {status && !redefinida ? <Text accessibilityRole="alert" style={styles.error}>{status}</Text> : null}
      <PrimaryButton label={label} disabled={!canSubmit} onPress={submit} />
      {busy ? <Text accessibilityLiveRegion="polite" style={styles.label}>{t('common.loading')}</Text> : null}
      {senha && !registering ? (
        <SecondaryButton
          label={textoSenha.esqueci}
          disabled={busy}
          onPress={() => { setRedefinida(false); setRecuperando(true); }}
        />
      ) : null}
      <SecondaryButton
        label={t(registering ? 'perfil.backup.jaTemConta' : 'perfil.backup.semConta')}
        disabled={busy}
        onPress={() => setMode(registering ? 'login' : 'register')}
      />
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    label: { fontSize: 15, color: c.textPrimary },
    error: { fontSize: 14, color: c.error },
    input: {
      minHeight: 48, backgroundColor: c.inputBg, borderWidth: 1, borderColor: c.inputBorder,
      borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: c.inputText, fontSize: 16,
    },
  });
}
