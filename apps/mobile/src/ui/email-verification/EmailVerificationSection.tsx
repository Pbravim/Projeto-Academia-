import type { EmailVerificationStatusDto } from '@academia/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { emailVerificationTranslations } from './translations';
import { type EmailVerificationActions, useEmailVerification } from './useEmailVerification';

export type { EmailVerificationActions } from './useEmailVerification';

function useResendCooldown(retryAt: string | null | undefined) {
  const [elapsed, setElapsed] = useState<string>();
  const waiting = !!retryAt && elapsed !== retryAt && Date.parse(retryAt) > Date.now();
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setElapsed(retryAt), Date.parse(retryAt) - Date.now());
    return () => clearTimeout(timer);
  }, [retryAt, waiting]);
  return waiting;
}

interface Props {
  accountEmail: string | null;
  actions: EmailVerificationActions;
  onVerified?: () => void;
}

export function EmailVerificationSection({ accountEmail, actions, onVerified }: Props) {
  const text = emailVerificationTranslations[useLocale()];
  const styles = makeStyles(useTheme());
  const verification = useEmailVerification(actions);
  const { status, busy, load } = verification;
  const state = status?.state;
  useEffect(() => {
    if (state === 'verified') onVerified?.();
  }, [state, onVerified]);

  return (
    <View style={styles.section}>
      <Text style={styles.email}>{status?.email ?? accountEmail}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.message}>
        {state ? text[state] : busy ? text.loading : text.unavailable}
      </Text>
      {status && state !== 'verified' ? (
        <VerificationControls status={status} verification={verification} text={text} styles={styles} />
      ) : null}
      {!state && !busy ? <SecondaryButton label={text.retryStatus} onPress={load} /> : null}
    </View>
  );
}

interface VerificationControlsProps {
  status: EmailVerificationStatusDto;
  verification: ReturnType<typeof useEmailVerification>;
  text: typeof emailVerificationTranslations['pt-BR'];
  styles: ReturnType<typeof makeStyles>;
}

function VerificationControls({ status, verification, text, styles }: VerificationControlsProps) {
  const { state, retryAt } = status;
  const { busy, error, code, setCode, request, confirm } = verification;
  const coolingDown = useResendCooldown(retryAt);
  const canEnterCode = state === 'sent' || state === 'sending' || state === 'delivery-failed';

  return (
    <>
      {canEnterCode ? (
        <View style={styles.section}>
          <Text style={styles.message}>{text.code}</Text>
          <TextInput
            accessibilityLabel={text.code}
            style={styles.input}
            value={code}
            onChangeText={setCode}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="one-time-code"
          />
          <PrimaryButton label={text.confirm} disabled={busy || !/^[a-f0-9]{24}$/i.test(code.trim())} onPress={confirm} />
        </View>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{text[error]}</Text> : null}
      {coolingDown ? <Text style={styles.message}>{text.cooldown}</Text> : null}
      <SecondaryButton label={state === 'unverified' ? text.request : text.resend} disabled={busy || coolingDown} onPress={request} />
      {busy ? <Text accessibilityLiveRegion="polite" style={styles.message}>{text.working}</Text> : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 8 },
    email: { fontSize: 16, fontWeight: '700', color: c.textPrimary },
    message: { fontSize: 14, color: c.textSecondary },
    error: { fontSize: 14, color: c.error },
    input: {
      minHeight: 48, backgroundColor: c.inputBg, borderWidth: 1, borderColor: c.inputBorder,
      borderRadius: 10, paddingHorizontal: 12, color: c.inputText, fontSize: 16,
    },
  });
}
