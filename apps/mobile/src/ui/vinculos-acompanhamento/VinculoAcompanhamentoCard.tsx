import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import type { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { AvaliacoesVinculo } from '../avaliacoes/AvaliacoesVinculo';
import { ConversaAcompanhamento } from '../chat-acompanhamento/ConversaAcompanhamento';
import type { ChatClient } from '../chat-acompanhamento/useConversaAcompanhamento';
import { ConsultarResumoAcompanhamento, type ResumoAcompanhamentoClient } from '../prescricoes/ConsultarResumoAcompanhamento';
import type { PecasDivulgacaoClient } from '../prescricoes/PecasDivulgacaoAcompanhamento';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';
import type { Suspensao } from '../shared/suspensao';
import { useTheme } from '../shared/theme';

import { CompartilhamentoItensVinculo, type ItensClient } from './CompartilhamentoItensVinculo';
import { CompartilhamentoSessoesVinculo, type RetornoApi, retornoApiDe } from './CompartilhamentoSessoesVinculo';
import { RelatorioCicloVinculo, type RelatoriosCicloDoCartao } from './RelatorioCicloVinculo';
import { vinculoText } from './translations';

type Encerrar = (registro: RegistroVinculoAcompanhamento) => Promise<void>;

type ClienteSessoes = Pick<VinculoAcompanhamentoApi, 'consultarCompartilhamento' | 'concederCompartilhamento' | 'revogarCompartilhamento' | 'listarSessoesCompartilhadas'>
  & Partial<RetornoApi>;

export function VinculoAcompanhamentoCard({ registro, onEncerrar, resumo, avaliacoes, chat, compartilhamento, itens, pecasDivulgacao, atendimentoSuspenso, relatoriosCiclo }: {
  registro: RegistroVinculoAcompanhamento;
  onEncerrar: Encerrar;
  resumo?: ResumoAcompanhamentoClient;
  avaliacoes?: AvaliacoesClient;
  chat?: ChatClient;
  compartilhamento?: ClienteSessoes;
  /** Concessões por item (#95), independentes do período de sessões. */
  itens?: ItensClient;
  pecasDivulgacao?: PecasDivulgacaoClient;
  /** Assinatura do personal em Modo de consulta: as ações de atendimento deste vínculo ficam suspensas. */
  atendimentoSuspenso?: boolean;
  /** Relatório do ciclo (P5): a escolha do aluno e a leitura do personal. */
  relatoriosCiclo?: RelatoriosCicloDoCartao;
}) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  const nome = registro.nome || text.semNome;
  // Vínculo em consulta pela redução (#111): o servidor recusa o atendimento; o motivo próprio vence o da assinatura.
  const suspenso: Suspensao = registro.emConsulta ? 'vinculo-em-consulta' : registro.papel === 'personal' && Boolean(atendimentoSuspenso);

  return (
    <View style={styles.card}>
      <CabecalhoVinculo registro={registro} nome={nome} />
      {registro.estado === 'ativo' ? (
        <FerramentasDoVinculoAtivo {...{ registro, nome, resumo, compartilhamento, itens, pecasDivulgacao, suspenso }} />
      ) : null}
      {relatoriosCiclo ? (
        <RelatorioCicloVinculo api={relatoriosCiclo.api} aoLigar={relatoriosCiclo.aoLigar} vinculoId={registro.id} papel={registro.papel}
          ativo={registro.estado === 'ativo'} />
      ) : null}
      {avaliacoes && (registro.papel === 'aluno' || registro.estado === 'ativo') ? (
        <AvaliacoesVinculo api={avaliacoes} vinculoId={registro.id} papel={registro.papel}
          suspenso={suspenso} />
      ) : null}
      {chat && (registro.estado === 'ativo' || registro.papel === 'aluno') ? (
        <ConversaAcompanhamento api={chat} id={registro.id} papel={registro.papel} nome={nome} historico={registro.estado === 'encerrado'} />
      ) : null}
      {registro.estado === 'ativo' ? <EncerrarVinculo {...{ registro, onEncerrar, nome }} /> : null}
    </View>
  );
}

function CabecalhoVinculo({ registro, nome }: { registro: RegistroVinculoAcompanhamento; nome: string }) {
  const locale = useLocale();
  const text = vinculoText[locale];
  const styles = makeStyles(useTheme());
  return (
    <>
      <Text accessibilityRole="header" style={styles.nome}>{nome}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.status}>{text[registro.estado]}</Text>
      {registro.emConsulta ? <Text style={styles.detail}>{text.emConsulta}</Text> : null}
      <Text style={styles.detail}>{text.inicio} · {formatFullDate(registro.iniciadoEm, locale)}</Text>
      {registro.encerradoEm ? (
        <Text style={styles.detail}>{text.fim} · {formatFullDate(registro.encerradoEm, locale)}</Text>
      ) : null}
      {registro.encerradoPor ? (
        <Text style={styles.detail}>{text[registro.encerradoPor === 'aluno' ? 'porAluno' : 'porPersonal']}</Text>
      ) : null}
    </>
  );
}

/** Consultas e autorizações que só existem com o vínculo ativo: resumo (#91), período (#94) e itens (#95); a peça de divulgação (#101) entra pelo resumo. */
function FerramentasDoVinculoAtivo({ registro, nome, resumo, compartilhamento, itens, pecasDivulgacao, suspenso }: {
  registro: RegistroVinculoAcompanhamento;
  nome: string;
  resumo?: ResumoAcompanhamentoClient;
  compartilhamento?: ClienteSessoes;
  itens?: ItensClient;
  pecasDivulgacao?: PecasDivulgacaoClient;
  suspenso?: Suspensao;
}) {
  return (
    <>
      {registro.papel === 'personal' && resumo ? (
        <ConsultarResumoAcompanhamento api={resumo} vinculoId={registro.id} nome={nome} pecasDivulgacao={pecasDivulgacao} suspenso={suspenso} />
      ) : null}
      {compartilhamento ? (
        <CompartilhamentoSessoesVinculo api={compartilhamento} vinculoId={registro.id} nome={nome} papel={registro.papel}
          retornoApi={retornoApiDe(compartilhamento)} />
      ) : null}
      {itens ? (
        <CompartilhamentoItensVinculo api={itens} vinculoId={registro.id} nome={nome} papel={registro.papel} />
      ) : null}
    </>
  );
}

function EncerrarVinculo({ registro, onEncerrar, nome }: {
  registro: RegistroVinculoAcompanhamento;
  onEncerrar: Encerrar;
  nome: string;
}) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  const [estado, setEstado] = useState<'fechado' | 'confirmar' | 'enviando' | 'erro'>('fechado');
  const efeito = text[registro.papel === 'aluno' ? 'efeitoAluno' : 'efeitoPersonal'];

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
    return <SecondaryButton label={`${text.encerrar} · ${nome}`} onPress={() => {
      setEstado('confirmar');
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(efeito);
    }} />;
  }
  const enviando = estado === 'enviando';
  return (
    <View style={styles.confirmacao}>
      <Text accessibilityLiveRegion="polite" style={styles.detail}>{enviando ? text.encerrando : efeito}</Text>
      {estado === 'erro' ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.status}>{text.erroEncerrar}</Text>
      ) : null}
      <SecondaryButton label={text.cancelar} disabled={enviando} onPress={() => setEstado('fechado')} />
      <SecondaryButton label={text.confirmar} disabled={enviando} onPress={() => { void encerrar(); }} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.cardAlt, borderRadius: 12, padding: 12, gap: 8 },
    nome: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    status: { color: c.textPrimary, fontSize: 15, fontWeight: '600' },
    detail: { color: c.textSecondary, fontSize: 15 },
    confirmacao: { gap: 8 },
  });
}
