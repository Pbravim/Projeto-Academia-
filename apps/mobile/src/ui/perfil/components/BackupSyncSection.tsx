import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ModelosPrescricao } from '../../../application/prescricoes/ModelosPrescricao';
import type { AvaliacoesClient } from '../../../infrastructure/avaliacoes/AvaliacoesApi';
import type { ConviteAcompanhamentoApi } from '../../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import type { PrescricoesApi } from '../../../infrastructure/prescricoes/PrescricoesApi';
import type { AssinaturaProfissionalClient } from '../../assinatura-profissional/AssinaturaProfissionalSection';
import { AtendimentoProfissional } from '../../assinatura-profissional/AtendimentoProfissional';
import { type ReducaoCapacidadeClient, ReducaoCapacidadeSection } from '../../assinatura-profissional/ReducaoCapacidadeSection';
import { type CadastroProfissionalClient, CadastroProfissionalSection } from '../../cadastro-profissional/CadastroProfissionalSection';
import type { ChatClient } from '../../chat-acompanhamento/useConversaAcompanhamento';
import { DadosGuardadosDaConta } from '../../conta/DadosGuardadosDaConta';
import { MinhaContaNaNuvem } from '../../conta/MinhaContaNaNuvem';
import { EnviarConviteNoPiloto } from '../../convites-acompanhamento/EnviarConviteForm';
import { type CotaProfissionalIaClient, CotaProfissionalIaSection } from '../../cota-profissional-ia/CotaProfissionalIaSection';
import { type EmailVerificationActions, EmailVerificationSection } from '../../email-verification/EmailVerificationSection';
import type { AvaliacaoIaClient } from '../../ia-treino/AvaliarTreinoIa';
import type { GeracaoIaClient } from '../../ia-treino/GerarTreinoIa';
import { PublicarPrescricao } from '../../prescricoes/PublicarPrescricao';
import { TrocarSenha } from '../../senha/TrocarSenha';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { RelatoriosCicloDoCartao } from '../../vinculos-acompanhamento/RelatorioCicloVinculo';
import { VinculosAcompanhamentoSection, type VinculosClient } from '../../vinculos-acompanhamento/VinculosAcompanhamentoSection';
import { type BackupSyncDependencies, useBackupSync } from '../hooks/useBackupSync';

import { ContaAccessForm } from './ContaAccessForm';

export interface ContaPerfilDependencies extends BackupSyncDependencies {
  cadastroProfissional?: CadastroProfissionalClient;
  emailVerification: EmailVerificationActions;
  convites?: ConviteAcompanhamentoApi;
  assinaturaProfissional?: AssinaturaProfissionalClient;
  cotaProfissionalIa?: CotaProfissionalIaClient;
  geracaoTreinoIa?: GeracaoIaClient;
  avaliacaoTreinoIa?: AvaliacaoIaClient;
  reducaoCapacidade?: ReducaoCapacidadeClient;
  vinculos?: VinculosClient;
  avaliacoes?: AvaliacoesClient;
  relatoriosCiclo?: RelatoriosCicloDoCartao;
  chat?: ChatClient;
  prescricoes?: PrescricoesApi;
  modelosPrescricao?: ModelosPrescricao;
}

export function BackupSyncSection({ backup }: { backup: ContaPerfilDependencies }) {
  const c = useTheme();
  const t = useT();
  const styles = makeStyles(c);
  const { authenticated, email: accountEmail, busy, status, login, register, logout, syncNow, senha, excluirConta } =
    useBackupSync(backup);

  return (
    <View style={styles.section}>
      <Text style={styles.label}>{t('perfil.backup.sectionLabel')}</Text>

      {authenticated ? (
        <View style={styles.card}>
          <Text style={styles.connected}>{t('perfil.backup.conectadoComo')}</Text>
          <EmailVerificationSection key={accountEmail} accountEmail={accountEmail} actions={backup.emailVerification} />
          {status ? <Text style={styles.status}>{status}</Text> : null}
          <Pressable
            disabled={busy}
            onPress={() => { void syncNow(); }}
            style={({ pressed }) => [styles.primaryBtn, (pressed || busy) ? { opacity: 0.7 } : null]}
          >
            {busy ? <ActivityIndicator size="small" color={c.accentText} /> : <Text style={styles.primaryBtnText}>{t('perfil.backup.sincronizarAgora')}</Text>}
          </Pressable>
          {senha ? <TrocarSenha key={`senha:${accountEmail}`} trocar={senha.trocar} /> : null}
          <Pressable onPress={() => { void logout(); }} style={styles.linkBtn}>
            <Text style={styles.linkText}>{t('perfil.backup.sair')}</Text>
          </Pressable>
          {backup.conta ? (
            <MinhaContaNaNuvem
              key={`conta:${accountEmail}`} excluir={excluirConta}
              baixarDados={backup.conta.baixarDados} compartilharDados={backup.conta.compartilharDados}
            />
          ) : null}
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.help}>{t('perfil.backup.help')}</Text>
          <ContaAccessForm {...{ busy, status, login, register, senha }} />
          {backup.conta ? <DadosGuardadosDaConta acoes={backup.conta} entrando={busy} /> : null}
        </View>
      )}
      {authenticated && backup.vinculos ? (
        <VinculosAcompanhamentoSection key={accountEmail} api={backup.vinculos} assinatura={backup.assinaturaProfissional} avisos={backup.convites ? () => backup.convites!.avisos() : undefined} resumo={backup.prescricoes} avaliacoes={backup.avaliacoes} chat={backup.chat} pecasDivulgacao={backup.prescricoes} relatoriosCiclo={backup.relatoriosCiclo} />
      ) : null}
      {backup.cadastroProfissional ? (
        <CadastroProfissionalSection
          key={accountEmail ?? ''}
          client={backup.cadastroProfissional}
          email={authenticated ? accountEmail : null}
          atendimentoContent={(
            <>
              <AtendimentoProfissional
                assinatura={backup.assinaturaProfissional}
                cotaIa={backup.cotaProfissionalIa ? <CotaProfissionalIaSection api={backup.cotaProfissionalIa} /> : null}
                convites={backup.convites ? <EnviarConviteNoPiloto api={backup.convites} /> : null}
                fichas={backup.prescricoes ? <PublicarPrescricao api={backup.prescricoes} modelos={backup.modelosPrescricao} ia={backup.geracaoTreinoIa} avaliacaoIa={backup.avaliacaoTreinoIa} relatorios={backup.relatoriosCiclo?.api} /> : null}
              />
              {backup.reducaoCapacidade ? <ReducaoCapacidadeSection api={backup.reducaoCapacidade} /> : null}
            </>
          )}
        />
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { marginTop: 8, gap: 10 },
    label: {
      fontSize: 13, fontWeight: '700', color: c.textLabel,
      textTransform: 'uppercase', letterSpacing: 0.5,
    },
    card: {
      backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder,
      padding: 16, gap: 10,
    },
    help: { fontSize: 13, color: c.textSecondary, lineHeight: 18 },
    connected: { fontSize: 12, color: c.textMeta },
    status: { fontSize: 13, color: c.textSecondary },
    primaryBtn: {
      backgroundColor: c.accent, borderRadius: 12, paddingVertical: 13,
      alignItems: 'center', justifyContent: 'center', marginTop: 2,
    },
    primaryBtnText: { color: c.accentText, fontWeight: '700', fontSize: 15 },
    linkBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 48, marginVertical: -4 },
    linkText: { color: c.accentInk, fontSize: 13, fontWeight: '600' },
  });
}
