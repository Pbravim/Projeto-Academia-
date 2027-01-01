import type { ConsultaConviteAcompanhamento } from '@academia/contracts';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import type { ConviteAcompanhamentoApi } from '../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { type EmailVerificationActions, EmailVerificationSection } from '../email-verification/EmailVerificationSection';
import type { ContaPerfilDependencies } from '../perfil/components/BackupSyncSection';
import { ContaAccessForm } from '../perfil/components/ContaAccessForm';
import { useBackupSync } from '../perfil/hooks/useBackupSync';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate, formatTime } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { OpcaoRetorno } from './OpcaoRetorno';
import { conviteText } from './translations';
import { useConvitePendente } from './useConvitePendente';

type Api = Pick<ConviteAcompanhamentoApi, 'consultar' | 'aceitar'>;
interface Convite {
  token: string;
  id: number;
}
interface Props {
  backup: ContaPerfilDependencies;
  api: Api;
  /** O convite virou vínculo: quem mostra o personal precisa conferir de novo. */
  aoVincular?: () => void;
}

export function EntradaConvite({ backup, api, aoVincular }: Props) {
  const { convite, fechar, descartar, guardarEspera } = useConvitePendente();
  if (!convite) return null;
  return <ConviteModal key={convite.id} {...{ convite, backup, api, aoVincular, fechar, descartar, guardarEspera }} />;
}

function ConviteModal({ convite, backup, api, aoVincular, fechar, descartar, guardarEspera }: Props & {
  convite: Convite;
  fechar: (id: number, preservar: boolean) => void;
  descartar: (id: number) => void;
  guardarEspera: (id: number, token: string, expiraEm: string) => void;
}) {
  const conta = useBackupSync(backup, false);
  const text = conviteText[useLocale()];
  const styles = makeStyles(useTheme());
  const [encerrado, setEncerrado] = useState(false);
  const [aguardandoVaga, setAguardandoVaga] = useState(false);
  const concluir = useCallback(() => {
    descartar(convite.id);
    setEncerrado(true);
  }, [convite.id, descartar]);
  const manterEspera = useCallback((expiraEm: string) => {
    guardarEspera(convite.id, convite.token, expiraEm);
    setAguardandoVaga(true);
  }, [convite.id, convite.token, guardarEspera]);
  const sair = () => fechar(convite.id, aguardandoVaga);

  return (
    <Modal visible onRequestClose={sair}>
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.content} accessibilityViewIsModal>
              <Text accessibilityRole="header" style={styles.title}>{text.titulo}</Text>
              <ConviteConta {...{ conta, api, aoVincular, convite, concluir, manterEspera }} verification={backup.emailVerification} />
              <SecondaryButton label={encerrado || aguardandoVaga ? text.fechar : text.descartar} onPress={sair} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

type Conta = ReturnType<typeof useBackupSync>;
function ConviteConta({ conta, api, aoVincular, convite, verification, concluir, manterEspera }: {
  conta: Conta;
  api: Api;
  aoVincular?: () => void;
  convite: Convite;
  verification: EmailVerificationActions;
  concluir: () => void;
  manterEspera: (expiraEm: string) => void;
}) {
  const text = conviteText[useLocale()];
  const styles = makeStyles(useTheme());
  if (!conta.ready) return <Text accessibilityLiveRegion="polite" style={styles.message}>{text.carregando}</Text>;
  if (!conta.authenticated || !conta.email) {
    return (
      <>
        <Text style={styles.message}>{text.entrar}</Text>
        <ContaAccessForm {...conta} />
      </>
    );
  }
  return (
    <AceiteConvite
      key={conta.email}
      token={convite.token}
      email={conta.email}
      logout={conta.logout}
      {...{ api, aoVincular, verification, concluir, manterEspera }}
    />
  );
}

type Situacao = ConsultaConviteAcompanhamento | { estado: 'carregando' | 'erro' };
type Escolha = Parameters<Api['aceitar']>[1];
function AceiteConvite({ token, email, logout, api, aoVincular, verification, concluir, manterEspera }: {
  token: string;
  email: string;
  logout: () => Promise<void>;
  api: Api;
  aoVincular?: () => void;
  verification: EmailVerificationActions;
  concluir: () => void;
  manterEspera: (expiraEm: string) => void;
}) {
  const locale = useLocale();
  const text = conviteText[locale];
  const styles = makeStyles(useTheme());
  const [situacao, setSituacao] = useState<Situacao>({ estado: 'carregando' });
  // Pré-marcada; sobrevive a falhas de envio desta conta e deste convite (o componente é recriado ao trocar qualquer um).
  const [compartilhar, setCompartilhar] = useState(true);
  const atualizar = useCallback(async (operation: 'consultar' | 'aceitar', escolha?: Escolha) => {
    setSituacao({ estado: 'carregando' });
    try {
      const result = operation === 'aceitar' && escolha ? await api.aceitar(token, escolha) : await api[operation](token);
      setSituacao(result);
      if (result.estado === 'aguardando-vaga') manterEspera(result.expiraEm);
      if ('vinculoId' in result) aoVincular?.();
      if ('vinculoId' in result || result.estado === 'expirado' || result.estado === 'invalido') concluir();
    } catch (error) {
      if (error instanceof NotAuthenticatedError) await logout().catch(() => undefined);
      setSituacao({ estado: 'erro' });
    }
  }, [api, token, aoVincular, concluir, logout, manterEspera]);
  const consultar = useCallback(() => { void atualizar('consultar'); }, [atualizar]);
  useEffect(consultar, [consultar]);

  if (situacao.estado === 'disponivel') {
    return (
      <>
        <Text style={styles.message}>{text.conviteDe}</Text>
        <Text style={styles.name}>{situacao.personal}</Text>
        <Text style={styles.message}>{text.validade} · {formatFullDate(new Date(situacao.expiraEm), locale)}</Text>
        {situacao.retorno ? (
          <OpcaoRetorno
            retorno={situacao.retorno}
            marcado={compartilhar}
            alternar={() => setCompartilhar((atual) => !atual)}
          />
        ) : null}
        <PrimaryButton label={text.aceitar} onPress={() => {
          const escolha = situacao.retorno
            ? { compartilharSessoesAnteriores: compartilhar, impressaoSessoesAnteriores: situacao.retorno.impressao }
            : undefined;
          void atualizar('aceitar', escolha);
        }} />
      </>
    );
  }

  return (
    <>
      <Text accessibilityLiveRegion="polite" style={styles.message}>{text[situacao.estado]}</Text>
      {situacao.estado === 'aguardando-vaga' ? (
        <>
          <Text style={styles.message}>
            {text.validadeEspera} · {formatFullDate(situacao.expiraEm, locale)} · {formatTime(situacao.expiraEm, locale)}
          </Text>
          <PrimaryButton label={text.verificarSituacao} onPress={consultar} />
        </>
      ) : null}
      {situacao.estado === 'confirmar-email' ? (
        <EmailVerificationSection accountEmail={email} actions={verification} onVerified={consultar} />
      ) : null}
      {situacao.estado === 'conta-incorreta' ? (
        <PrimaryButton label={text.sair} onPress={() => { void logout().catch(() => setSituacao({ estado: 'erro' })); }} />
      ) : null}
      {situacao.estado === 'retorno-alterado' ? <PrimaryButton label={text.revisar} onPress={consultar} /> : null}
      {situacao.estado === 'erro' || situacao.estado === 'personal-indisponivel' ? (
        <PrimaryButton label={text.tentar} onPress={consultar} />
      ) : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.background },
    scroll: { padding: 24 },
    content: {
      alignSelf: 'center', width: '100%', maxWidth: 520, padding: 16, gap: 12,
      backgroundColor: c.card, borderColor: c.cardBorder, borderWidth: 1, borderRadius: 16,
    },
    title: { color: c.textPrimary, fontSize: 23, fontWeight: '800' },
    name: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    message: { color: c.textSecondary, fontSize: 16, lineHeight: 22 },
  });
}
