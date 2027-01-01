import type { AvisoContaAcompanhamento, EventoAvisoConta, PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import type { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import type { AssinaturaProfissionalClient } from '../assinatura-profissional/AssinaturaProfissionalSection';
import { HistoricosPreservados } from '../chat-acompanhamento/HistoricosPreservados';
import type { ChatClient } from '../chat-acompanhamento/useConversaAcompanhamento';
import type { ResumoAcompanhamentoClient } from '../prescricoes/ConsultarResumoAcompanhamento';
import { PecasDivulgacaoAcompanhamento, type PecasDivulgacaoClient } from '../prescricoes/PecasDivulgacaoAcompanhamento';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import type { ItensClient } from './CompartilhamentoItensVinculo';
import { EncerrarVinculos } from './EncerrarVinculos';
import type { RelatoriosCicloDoCartao } from './RelatorioCicloVinculo';
import { vinculoText } from './translations';
import { VinculoAcompanhamentoCard } from './VinculoAcompanhamentoCard';

export type VinculosClient = Pick<VinculoAcompanhamentoApi, 'consultar' | 'encerrar'> & Partial<Pick<VinculoAcompanhamentoApi, 'consultarCompartilhamento' | 'concederCompartilhamento' | 'revogarCompartilhamento' | 'listarSessoesCompartilhadas'
  | 'consultarRetorno' | 'revogarRetorno'>> & Partial<ItensClient>;

function clienteItens(api: VinculosClient): ItensClient | undefined {
  return api.listarItensCompartilhaveis && api.concederItem && api.revogarItem && api.listarItensCompartilhados
    && api.lerAvaliacaoCompartilhada && api.abrirFotoCompartilhada ? api as ItensClient : undefined;
}
const papeis = ['aluno', 'personal'] satisfies PapelNoVinculo[];

// Record exaustivo: evento novo no contrato não compila sem texto. Evento que o app não conhece
// (servidor mais novo que o build) não é exibido, em vez de herdar o texto de outro evento.
function textoDoAviso(text: { avisoPromocao: string; avisoPecaRevogada: string }, evento: string): string | undefined {
  const textos: Record<EventoAvisoConta, string> = {
    'vinculo-promovido': text.avisoPromocao,
    'peca-divulgacao-revogada': text.avisoPecaRevogada,
  };
  return Object.hasOwn(textos, evento) ? textos[evento as EventoAvisoConta] : undefined;
}

interface Props {
  api: VinculosClient;
  avisos?: () => Promise<AvisoContaAcompanhamento[]>;
  resumo?: ResumoAcompanhamentoClient;
  avaliacoes?: AvaliacoesClient;
  chat?: ChatClient;
  pecasDivulgacao?: PecasDivulgacaoClient;
  /** Com ela, os vínculos em que a conta é personal refletem o Modo de consulta da assinatura. */
  assinatura?: Pick<AssinaturaProfissionalClient, 'consultar'>;
  relatoriosCiclo?: RelatoriosCicloDoCartao;
}

export function VinculosAcompanhamentoSection({ api, avisos, resumo, avaliacoes, chat, pecasDivulgacao, assinatura, relatoriosCiclo }: Props) {
  const [aberto, setAberto] = useState(false);
  const text = vinculoText[useLocale()];
  const c = useTheme();
  const styles = makeStyles(c);
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={styles.title}>{text.titulo}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: aberto }}
        onPress={() => setAberto(!aberto)}
        style={({ pressed }) => [styles.toggle, pressed ? { opacity: c.pressedOpacity } : null]}
      >
        <Text style={styles.toggleText}>{aberto ? text.fechar : text.abrir}</Text>
      </Pressable>
      {aberto ? <VinculosConteudo api={api} avisos={avisos} resumo={resumo} avaliacoes={avaliacoes} chat={chat} pecasDivulgacao={pecasDivulgacao} assinatura={assinatura} relatoriosCiclo={relatoriosCiclo} /> : null}
    </ContentCard>
  );
}

type Consulta =
  | { estado: 'carregando' }
  | { estado: 'erro' }
  | { estado: 'consultado'; vinculos: RegistroVinculoAcompanhamento[] };

function VinculosConteudo({ api, avisos, resumo, avaliacoes, chat, pecasDivulgacao, assinatura, relatoriosCiclo }: Props) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [encerramentosPendentes, setEncerramentosPendentes] = useState(0);
  const [notificacoes, setNotificacoes] = useState<AvisoContaAcompanhamento[]>([]);
  const [atendimentoSuspenso, setAtendimentoSuspenso] = useState(false);
  const [assinaturaFalhou, setAssinaturaFalhou] = useState(false);
  // Sem resposta nada é travado (o servidor recusa a operação suspensa), mas a falha fica visível, com nova tentativa.
  const consultarAssinatura = useCallback(async () => {
    if (!assinatura) return;
    try {
      setAtendimentoSuspenso((await assinatura.consultar()).acesso === 'em-consulta');
      setAssinaturaFalhou(false);
    } catch {
      setAssinaturaFalhou(true);
    }
  }, [assinatura]);
  const consultar = useCallback(async () => {
    setConsulta({ estado: 'carregando' });
    let atendeAlguem = false;
    try {
      const vinculos = (await Promise.all(papeis.map((papel) => api.consultar(papel)))).flat();
      atendeAlguem = vinculos.some((vinculo) => vinculo.papel === 'personal' && vinculo.estado === 'ativo');
      setConsulta({ estado: 'consultado', vinculos });
    } catch {
      setConsulta({ estado: 'erro' });
    }
    if (atendeAlguem) await consultarAssinatura(); else setAssinaturaFalhou(false);
    if (avisos) {
      try { setNotificacoes(await avisos()); } catch { /* O aviso não impede a consulta de vínculos. */ }
    }
  }, [api, avisos, consultarAssinatura]);
  useEffect(() => { void consultar(); }, [consultar]);

  async function encerrar(vinculo: RegistroVinculoAcompanhamento) {
    setEncerramentosPendentes((total) => total + 1);
    try {
      const atualizado = await api.encerrar(vinculo.papel, vinculo.id);
      setConsulta((anterior) => anterior.estado === 'consultado' ? {
        ...anterior,
        vinculos: anterior.vinculos.map((item) => item.id === atualizado.id ? atualizado : item),
      } : anterior);
    } finally {
      setEncerramentosPendentes((total) => total - 1);
    }
  }

  const avisosVisiveis = notificacoes.flatMap((aviso) => {
    const conteudo = textoDoAviso(text, aviso.evento);
    return conteudo ? [{ id: aviso.id, texto: conteudo }] : [];
  });
  if (consulta.estado === 'carregando') {
    return <Text accessibilityLiveRegion="polite" style={styles.text}>{text.carregando}</Text>;
  }
  return (
    <>
      {consulta.estado === 'erro' ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.text}>{text.erroConsulta}</Text>
      ) : <VinculosLista vinculos={consulta.vinculos} api={api} resumo={resumo} avaliacoes={avaliacoes} chat={chat} pecasDivulgacao={pecasDivulgacao} atendimentoSuspenso={atendimentoSuspenso} relatoriosCiclo={relatoriosCiclo} />}
      {assinaturaFalhou ? <View style={styles.noticeList}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.text}>{text.erroAssinatura}</Text>
        <SecondaryButton label={text.tentarAssinatura} onPress={() => { void consultarAssinatura(); }} />
      </View> : null}
      {avisosVisiveis.length ? <View accessibilityLiveRegion="polite" style={styles.noticeList}>
        {avisosVisiveis.map((aviso) => <Text key={aviso.id} style={styles.notice}>{aviso.texto}</Text>)}
      </View> : null}
      <SecondaryButton disabled={encerramentosPendentes > 0} label={text.atualizar} onPress={() => { void consultar(); }} />
      {chat ? <HistoricosPreservados api={chat} /> : null}
      {consulta.estado === 'consultado' ? <EncerrarVinculos vinculos={consulta.vinculos} onEncerrar={encerrar} /> : null}
    </>
  );
}

function VinculosLista({ vinculos, api, resumo, avaliacoes, chat, pecasDivulgacao, atendimentoSuspenso, relatoriosCiclo }: {
  vinculos: RegistroVinculoAcompanhamento[];
  api: VinculosClient;
  resumo?: ResumoAcompanhamentoClient;
  avaliacoes?: AvaliacoesClient;
  chat?: ChatClient;
  pecasDivulgacao?: PecasDivulgacaoClient;
  atendimentoSuspenso: boolean;
  relatoriosCiclo?: RelatoriosCicloDoCartao;
}) {
  const text = vinculoText[useLocale()];
  const styles = makeStyles(useTheme());
  if (!vinculos.length) return <Text accessibilityLiveRegion="polite" style={styles.text}>{text.vazio}</Text>;

  return papeis.map((papel) => {
    const lista = vinculos.filter((vinculo) => vinculo.papel === papel);
    if (!lista.length) return null;
    return (
      <View key={papel} style={styles.group}>
        <Text accessibilityRole="header" style={styles.title}>{text[papel]}</Text>
        {lista.map((registro) => <VinculoAcompanhamentoCard key={registro.id} {...{ registro, resumo, avaliacoes, chat, atendimentoSuspenso, relatoriosCiclo }}
          compartilhamento={api.consultarCompartilhamento && api.concederCompartilhamento && api.revogarCompartilhamento && api.listarSessoesCompartilhadas
            ? api as VinculoAcompanhamentoApi : undefined} itens={clienteItens(api)} pecasDivulgacao={pecasDivulgacao} />)}
        {pecasDivulgacao ? <PecasDivulgacaoAcompanhamento api={pecasDivulgacao} papel={papel} suspenso={papel === 'personal' && atendimentoSuspenso} /> : null}
      </View>
    );
  });
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    title: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    text: { color: c.textSecondary, fontSize: 15 },
    group: { gap: 16 },
    noticeList: { gap: 8, borderLeftWidth: 3, borderLeftColor: c.accent, paddingLeft: 12 },
    notice: { color: c.textPrimary, fontSize: 15, lineHeight: 22 },
    toggle: {
      minHeight: 48, padding: 12, borderRadius: 14, borderWidth: 1.5,
      borderColor: c.textPrimary, alignItems: 'center', justifyContent: 'center',
    },
    toggleText: { color: c.textPrimary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  });
}
