import type { PecaDivulgacao } from '@academia/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { type PrescricoesApi, PrescricoesApiError, vinculoEmConsulta } from '../../infrastructure/prescricoes/PrescricoesApi';
import { acompanhamentoSomenteLeitura } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';
import { DangerButton } from '../shared/components/DangerButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { type AppLocale, useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { prescricaoText } from './prescricaoText';

export type PecasDivulgacaoClient = Pick<PrescricoesApi,
  'listarPecasDivulgacao' | 'aprovarCanaisPeca' | 'baixarPecaDivulgacao' | 'criarPecaDivulgacao' | 'proporCanaisPeca' | 'revogarPecaDivulgacao'>;

type Papel = 'aluno' | 'personal';
interface Props {
  api: PecasDivulgacaoClient;
  papel: Papel;
  /** Assinatura do personal em Modo de consulta: propor canais fica suspenso; listar e baixar seguem. */
  suspenso?: boolean;
}

export const textosPecasDivulgacao = {
  'pt-BR': {
    abrir: 'Abrir', fechar: 'Fechar', paraAprovar: 'Divulgação para minha aprovação', minhas: 'Minhas peças de divulgação',
    explicaAluno: 'Material de divulgação do seu personal com a sua evolução de carga. Nada pode ser publicado sem a sua aprovação.',
    titulo: 'Peças de divulgação', carregando: 'Carregando…', tentar: 'Tentar novamente', atualizar: 'Atualizar peças',
    vazio: 'Nenhuma peça por enquanto.', escolha: 'Selecione cada canal que deseja aprovar:', pendente: 'aguardando aceite',
    aceito: 'aceito', aprovar: 'Aprovar canais selecionados', aceiteRegistrado: 'Aceite registrado.',
    falhaSalvar: 'Não foi possível salvar. Tente novamente.', baixar: 'Baixar', salvarArquivo: 'Salvar peça aprovada',
    falhaBaixar: 'Download indisponível. Tente novamente.', propor: 'Propor outros canais (separados por vírgula)',
    novosCanais: 'Novos canais', enviarProposta: 'Enviar proposta de canal', propostaEnviada: 'Nova proposta de canal enviada.',
    falhaEnviar: 'Não foi possível enviar. Tente novamente.', enviando: 'Enviando…', revogada: 'Autorização revogada.',
    revogar: 'Revogar autorização', cancelar: 'Cancelar', confirmarRevogar: 'Confirmar revogação', revogando: 'Revogando…',
    efeitoRevogar: 'Revogar fecha todos os canais desta peça: o personal não poderá mais baixá-la pelo app e será avisado. '
      + 'Cópias baixadas antes podem continuar fora do app. Seus treinos e as outras peças não mudam.',
    revogacaoRegistrada: 'Autorização revogada. O personal foi avisado.', falhaRevogar: 'Não foi possível revogar. Tente novamente.',
    downloadRevogado: 'Esta peça não está mais autorizada para download.',
    propostaSuspensa: 'Novas propostas de canal suspensas: a área profissional está em modo de consulta até a renovação da assinatura.',
    propostaSuspensaVinculo: 'Novas propostas de canal suspensas: este vínculo está em modo de consulta porque o limite de alunos ativos foi reduzido.',
  },
  'en-US': {
    abrir: 'Open', fechar: 'Close', paraAprovar: 'Artwork awaiting my approval', minhas: 'My promotional artwork',
    explicaAluno: 'Promotional material from your trainer showing your load progress. Nothing can be published without your approval.',
    titulo: 'Approved artwork', carregando: 'Loading…', tentar: 'Retry', atualizar: 'Refresh artwork',
    vazio: 'No artwork yet.', escolha: 'Choose each channel to approve:', pendente: 'pending approval',
    aceito: 'approved', aprovar: 'Approve selected channels', aceiteRegistrado: 'Approval recorded.',
    falhaSalvar: 'Could not save. Try again.', baixar: 'Download', salvarArquivo: 'Save approved artwork',
    falhaBaixar: 'Download unavailable. Try again.', propor: 'Propose additional channels (comma separated)',
    novosCanais: 'Additional channels', enviarProposta: 'Send channel proposal', propostaEnviada: 'New channel request sent.',
    falhaEnviar: 'Could not send. Try again.', enviando: 'Sending…', revogada: 'Authorization revoked.',
    revogar: 'Revoke authorization', cancelar: 'Cancel', confirmarRevogar: 'Confirm revocation', revogando: 'Revoking…',
    efeitoRevogar: 'Revoking closes every channel of this artwork: your trainer can no longer download it in the app and will be notified. '
      + 'Copies downloaded before may remain outside the app. Your workouts and other artwork stay unchanged.',
    revogacaoRegistrada: 'Authorization revoked. Your trainer was notified.', falhaRevogar: 'Could not revoke. Try again.',
    downloadRevogado: 'This artwork is no longer authorized for download.',
    propostaSuspensa: 'New channel proposals are suspended: the professional area is read-only until the subscription is renewed.',
    propostaSuspensaVinculo: 'New channel proposals are suspended: this relationship is read-only because the active client limit was reduced.',
  },
};
type Textos = typeof textosPecasDivulgacao['pt-BR'];

function usePecasUi() {
  const c = useTheme();
  const locale: AppLocale = useLocale() === 'en-US' ? 'en-US' : 'pt-BR';
  const { erroVinculoEmConsulta, acompanhamentoSomenteLeitura: erroSomenteLeitura } = prescricaoText[locale];
  return { locale, texto: textosPecasDivulgacao[locale], erroVinculoEmConsulta, erroSomenteLeitura, c, styles: makeStyles(c) };
}

// A lista só é consultada quando aberta: nenhum pedido sai ao montar o Perfil.
export function PecasDivulgacaoAcompanhamento({ api, papel, suspenso }: Props) {
  const [aberto, setAberto] = useState(false);
  const { texto, styles } = usePecasUi();
  return <>
    <SecondaryButton label={`${aberto ? texto.fechar : texto.abrir} · ${papel === 'aluno' ? texto.paraAprovar : texto.minhas}`}
      onPress={() => setAberto((valor) => !valor)} />
    {papel === 'aluno' ? <Text style={styles.body}>{texto.explicaAluno}</Text> : null}
    {aberto ? <ListaPecas api={api} papel={papel} suspenso={suspenso} /> : null}
  </>;
}

function ListaPecas({ api, papel, suspenso }: Props) {
  const [pecas, setPecas] = useState<PecaDivulgacao[]>([]);
  const [estado, setEstado] = useState<'carregando' | 'consultado' | 'erro'>('carregando');
  const [mensagem, setMensagem] = useState<Mensagem | null>(null);
  const { texto, styles } = usePecasUi();
  const carregar = useCallback(async () => {
    setEstado('carregando');
    try {
      const lista = await api.listarPecasDivulgacao(papel);
      if (!Array.isArray(lista)) throw new Error('Resposta inválida.');
      setPecas(lista); setEstado('consultado');
    } catch { setEstado('erro'); }
  }, [api, papel]);
  useEffect(() => { void carregar(); }, [carregar]);
  const Card = papel === 'aluno' ? CardPecaAluno : CardPecaPersonal;

  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>{texto.titulo}</Text>
    {estado === 'carregando' ? <Text accessibilityLiveRegion="polite" style={styles.body}>{texto.carregando}</Text> : null}
    {estado === 'erro' ? <SecondaryButton label={texto.tentar} onPress={() => { void carregar(); }} /> : null}
    {estado === 'consultado' ? <SecondaryButton label={texto.atualizar} onPress={() => { void carregar(); }} /> : null}
    {estado === 'consultado' && !pecas.length ? <Text style={styles.body}>{texto.vazio}</Text> : null}
    {pecas.map((peca) => <Card key={peca.id} api={api} peca={peca} suspenso={suspenso} avisar={(conteudo, erro = false) => setMensagem({ texto: conteudo, erro })} recarregar={carregar} />)}
    {mensagem ? <MensagemPecas {...mensagem} /> : null}
  </View>;
}

interface Mensagem { texto: string; erro: boolean }

// Falhas viram alerta assertivo; confirmações são anunciadas sem interromper o leitor de tela.
function MensagemPecas({ texto, erro }: Mensagem) {
  const { styles } = usePecasUi();
  if (erro) return <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{texto}</Text>;
  return <Text accessibilityLiveRegion="polite" style={styles.body}>{texto}</Text>;
}

interface CardProps {
  api: PecasDivulgacaoClient;
  peca: PecaDivulgacao;
  avisar: (mensagem: string, erro?: boolean) => void;
  recarregar: () => Promise<void>;
  suspenso?: boolean;
}

// Evita toque duplo: a ação fica desabilitada até a resposta chegar.
function useEnvio() {
  const [enviando, setEnviando] = useState(false);
  const enviar = useCallback(async (acao: () => Promise<void>) => {
    setEnviando(true);
    try { await acao(); } finally { setEnviando(false); }
  }, []);
  return { enviando, enviar };
}

function Snapshot({ peca, texto }: { peca: PecaDivulgacao; texto: Textos }) {
  const { styles, locale } = usePecasUi();
  return <>
    <Text accessibilityRole="header" style={styles.heading}>{peca.snapshot.exercicio}</Text>
    <Text style={styles.body}>{peca.snapshot.inicio} – {peca.snapshot.fim}</Text>
    <Text style={styles.body}>{peca.snapshot.cargas.map(({ data, cargaMaximaKg }) => `${data}: ${formatNumber(cargaMaximaKg, locale)} kg`).join(' · ')}</Text>
    {peca.revogadaEm ? <Text style={styles.body}>{texto.revogada}</Text> : null}
  </>;
}

function CardPecaAluno({ api, peca, avisar, recarregar }: CardProps) {
  const { texto, erroSomenteLeitura, styles } = usePecasUi();
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const { enviando, enviar } = useEnvio();
  const pendentes = peca.revogadaEm ? [] : peca.canais.filter(({ estado }) => estado === 'pendente');
  const alternar = (nome: string) => setSelecionados((atuais) =>
    atuais.includes(nome) ? atuais.filter((atual) => atual !== nome) : [...atuais, nome]);
  const aprovar = () => enviar(async () => {
    try {
      await api.aprovarCanaisPeca(peca.id, { canais: selecionados });
      setSelecionados([]);
      avisar(texto.aceiteRegistrado);
      await recarregar();
    } catch (erro) { avisar(acompanhamentoSomenteLeitura(erro) ? erroSomenteLeitura : texto.falhaSalvar, true); }
  });

  return <View style={styles.card}>
    <Snapshot peca={peca} texto={texto} />
    {pendentes.length ? <Text style={styles.body}>{texto.escolha}</Text> : null}
    {pendentes.map(({ nome }) => {
      const ativo = selecionados.includes(nome);
      return <Pressable key={nome} accessibilityRole="checkbox" accessibilityState={{ checked: ativo }}
        accessibilityLabel={`${nome} · ${texto.pendente}`} onPress={() => alternar(nome)} style={styles.checkbox}>
        <Text style={styles.body}>{ativo ? '☑' : '☐'} {nome} · {texto.pendente}</Text>
      </Pressable>;
    })}
    {pendentes.length ? <SecondaryButton disabled={enviando || !selecionados.length}
      label={enviando ? texto.enviando : texto.aprovar} onPress={() => { void aprovar(); }} /> : null}
    {peca.canais.filter(({ estado }) => estado === 'aceito').map(({ nome }) =>
      <Text key={nome} style={styles.body}>{nome} · {texto.aceito}</Text>)}
    {peca.revogadaEm ? null : <RevogarPeca api={api} peca={peca} avisar={avisar} recarregar={recarregar} />}
  </View>;
}

// Revogação em dois passos: o primeiro toque só explica o efeito; a peça muda quando o servidor confirma.
function RevogarPeca({ api, peca, avisar, recarregar }: CardProps) {
  const { texto, styles } = usePecasUi();
  const [confirmando, setConfirmando] = useState(false);
  const { enviando, enviar } = useEnvio();
  const revogar = () => enviar(async () => {
    try {
      await api.revogarPecaDivulgacao(peca.id);
      setConfirmando(false);
      avisar(texto.revogacaoRegistrada);
      await recarregar();
    } catch { avisar(texto.falhaRevogar, true); }
  });
  if (!confirmando) return <DangerButton label={texto.revogar} onPress={() => setConfirmando(true)} />;
  return <View style={styles.confirmacao}>
    <Text accessibilityLiveRegion="polite" style={styles.body}>{texto.efeitoRevogar}</Text>
    <SecondaryButton disabled={enviando} label={texto.cancelar} onPress={() => setConfirmando(false)} />
    <DangerButton disabled={enviando} label={enviando ? texto.revogando : texto.confirmarRevogar} onPress={() => { void revogar(); }} />
  </View>;
}

function CardPecaPersonal({ api, peca, avisar, recarregar, suspenso }: CardProps) {
  const { texto, erroVinculoEmConsulta, c, styles } = usePecasUi();
  const [novos, setNovos] = useState('');
  // A assinatura em consulta suspende todas as peças; a marca do servidor, só as do vínculo em consulta.
  const semPropor = Boolean(suspenso || peca.emConsulta);
  const { enviando, enviar } = useEnvio();
  const aceitos = peca.revogadaEm ? [] : peca.canais.filter(({ estado }) => estado === 'aceito');
  // O arquivo é buscado de novo a cada toque: a autorização do servidor vale para cada download.
  const baixar = (canal: string) => enviar(async () => {
    try {
      const bytes = await api.baixarPecaDivulgacao(peca.id, canal);
      // Import tardio: expo-file-system só carrega quando há um download de fato.
      const { compartilharArquivoSvg } = await import('../../infrastructure/treinos/compartilharArquivoSvg');
      await compartilharArquivoSvg('evolucao-carga.svg', new TextDecoder().decode(bytes), texto.salvarArquivo);
    } catch (erro) {
      // 404 é o estado confirmado pelo servidor (revogada ou sem aceite): recarrega para tirar o botão.
      if (erro instanceof PrescricoesApiError && erro.status === 404) {
        avisar(texto.downloadRevogado, true);
        await recarregar();
      } else avisar(texto.falhaBaixar, true);
    }
  });
  const propor = () => enviar(async () => {
    try {
      await api.proporCanaisPeca(peca.id, novos.split(',').map((canal) => canal.trim()).filter(Boolean));
      setNovos('');
      avisar(texto.propostaEnviada);
      await recarregar();
    } catch (erro) {
      // Lista desatualizada: o vínculo entrou em consulta depois. Recarrega para a marca desabilitar a ação.
      if (vinculoEmConsulta(erro)) {
        avisar(erroVinculoEmConsulta, true);
        await recarregar();
      } else avisar(texto.falhaEnviar, true);
    }
  });

  return <View style={styles.card}>
    <Snapshot peca={peca} texto={texto} />
    {aceitos.map(({ nome }) => <SecondaryButton key={nome} disabled={enviando}
      label={`${texto.baixar} · ${nome}`} onPress={() => { void baixar(nome); }} />)}
    {peca.revogadaEm ? null : <>
      <Text style={styles.body}>{texto.propor}</Text>
      <TextInput accessibilityLabel={texto.novosCanais} value={novos} onChangeText={setNovos}
        editable={!enviando && !semPropor} selectionColor={c.accentInk} style={styles.input} />
      <SecondaryButton disabled={enviando || semPropor || !novos.trim()} label={enviando ? texto.enviando : texto.enviarProposta}
        onPress={() => { void propor(); }} />
      {semPropor ? <Text accessibilityLiveRegion="polite" style={styles.body}>{suspenso ? texto.propostaSuspensa : texto.propostaSuspensaVinculo}</Text> : null}
    </>}
  </View>;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 10 }, card: { backgroundColor: c.cardAlt, borderRadius: 12, padding: 12, gap: 8 },
    heading: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    body: { color: c.textSecondary, fontSize: 15 },
    erro: { color: c.error, fontSize: 15, fontWeight: '600' },
    confirmacao: { gap: 8 },
    checkbox: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
    input: {
      minHeight: 48, fontSize: 16, paddingHorizontal: 12, color: c.inputText,
      backgroundColor: c.inputBg, borderColor: c.inputBorder, borderWidth: 1, borderRadius: 10,
    },
  });
}
