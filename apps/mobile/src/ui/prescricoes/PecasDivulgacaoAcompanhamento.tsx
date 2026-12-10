import type { PecaDivulgacao } from '@academia/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

export type PecasDivulgacaoClient = Pick<PrescricoesApi,
  'listarPecasDivulgacao' | 'aprovarCanaisPeca' | 'baixarPecaDivulgacao' | 'criarPecaDivulgacao' | 'proporCanaisPeca'>;

type Papel = 'aluno' | 'personal';
interface Props { api: PecasDivulgacaoClient; papel: Papel }

const textos = {
  'pt-BR': {
    abrir: 'Abrir', fechar: 'Fechar', paraAprovar: 'Peças para minha aprovação', minhas: 'Minhas peças de divulgação',
    titulo: 'Peças de divulgação', carregando: 'Carregando…', tentar: 'Tentar novamente', atualizar: 'Atualizar peças',
    vazio: 'Nenhuma peça por enquanto.', escolha: 'Selecione cada canal que deseja aprovar:', pendente: 'aguardando aceite',
    aceito: 'aceito', aprovar: 'Aprovar canais selecionados', aceiteRegistrado: 'Aceite registrado.',
    falhaSalvar: 'Não foi possível salvar. Tente novamente.', baixar: 'Baixar', salvarArquivo: 'Salvar peça aprovada',
    falhaBaixar: 'Download indisponível. Tente novamente.', propor: 'Propor outros canais (separados por vírgula)',
    novosCanais: 'Novos canais', enviarProposta: 'Enviar proposta de canal', propostaEnviada: 'Nova proposta de canal enviada.',
    falhaEnviar: 'Não foi possível enviar. Tente novamente.', enviando: 'Enviando…', revogada: 'Autorização revogada.',
  },
  'en-US': {
    abrir: 'Open', fechar: 'Close', paraAprovar: 'Artwork awaiting my approval', minhas: 'My promotional artwork',
    titulo: 'Approved artwork', carregando: 'Loading…', tentar: 'Retry', atualizar: 'Refresh artwork',
    vazio: 'No artwork yet.', escolha: 'Choose each channel to approve:', pendente: 'pending approval',
    aceito: 'approved', aprovar: 'Approve selected channels', aceiteRegistrado: 'Approval recorded.',
    falhaSalvar: 'Could not save. Try again.', baixar: 'Download', salvarArquivo: 'Save approved artwork',
    falhaBaixar: 'Download unavailable. Try again.', propor: 'Propose additional channels (comma separated)',
    novosCanais: 'Additional channels', enviarProposta: 'Send channel proposal', propostaEnviada: 'New channel request sent.',
    falhaEnviar: 'Could not send. Try again.', enviando: 'Sending…', revogada: 'Authorization revoked.',
  },
};
type Textos = typeof textos['pt-BR'];

function usePecasUi() {
  const c = useTheme();
  return { texto: textos[useLocale() === 'en-US' ? 'en-US' : 'pt-BR'], c, styles: makeStyles(c) };
}

// A lista só é consultada quando aberta: nenhum pedido sai ao montar o Perfil.
export function PecasDivulgacaoAcompanhamento({ api, papel }: Props) {
  const [aberto, setAberto] = useState(false);
  const { texto } = usePecasUi();
  return <>
    <SecondaryButton label={`${aberto ? texto.fechar : texto.abrir} · ${papel === 'aluno' ? texto.paraAprovar : texto.minhas}`}
      onPress={() => setAberto((valor) => !valor)} />
    {aberto ? <ListaPecas api={api} papel={papel} /> : null}
  </>;
}

function ListaPecas({ api, papel }: Props) {
  const [pecas, setPecas] = useState<PecaDivulgacao[]>([]);
  const [estado, setEstado] = useState<'carregando' | 'consultado' | 'erro'>('carregando');
  const [mensagem, setMensagem] = useState('');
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
    {pecas.map((peca) => <Card key={peca.id} api={api} peca={peca} avisar={setMensagem} recarregar={carregar} />)}
    {mensagem ? <Text accessibilityLiveRegion="polite" style={styles.body}>{mensagem}</Text> : null}
  </View>;
}

interface CardProps {
  api: PecasDivulgacaoClient;
  peca: PecaDivulgacao;
  avisar: (mensagem: string) => void;
  recarregar: () => Promise<void>;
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
  const { styles } = usePecasUi();
  return <>
    <Text accessibilityRole="header" style={styles.heading}>{peca.snapshot.exercicio}</Text>
    <Text style={styles.body}>{peca.snapshot.inicio} – {peca.snapshot.fim}</Text>
    <Text style={styles.body}>{peca.snapshot.cargas.map(({ data, cargaMaximaKg }) => `${data}: ${cargaMaximaKg} kg`).join(' · ')}</Text>
    {peca.revogadaEm ? <Text style={styles.body}>{texto.revogada}</Text> : null}
  </>;
}

function CardPecaAluno({ api, peca, avisar, recarregar }: CardProps) {
  const { texto, styles } = usePecasUi();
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
    } catch { avisar(texto.falhaSalvar); }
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
  </View>;
}

function CardPecaPersonal({ api, peca, avisar, recarregar }: CardProps) {
  const { texto, c, styles } = usePecasUi();
  const [novos, setNovos] = useState('');
  const { enviando, enviar } = useEnvio();
  const aceitos = peca.revogadaEm ? [] : peca.canais.filter(({ estado }) => estado === 'aceito');
  // O arquivo é buscado de novo a cada toque: a autorização do servidor vale para cada download.
  const baixar = (canal: string) => enviar(async () => {
    try {
      const bytes = await api.baixarPecaDivulgacao(peca.id, canal);
      // Import tardio: expo-file-system só carrega quando há um download de fato.
      const { compartilharArquivoSvg } = await import('../../infrastructure/treinos/compartilharArquivoSvg');
      await compartilharArquivoSvg('evolucao-carga.svg', new TextDecoder().decode(bytes), texto.salvarArquivo);
    } catch { avisar(texto.falhaBaixar); }
  });
  const propor = () => enviar(async () => {
    try {
      await api.proporCanaisPeca(peca.id, novos.split(',').map((canal) => canal.trim()).filter(Boolean));
      setNovos('');
      avisar(texto.propostaEnviada);
      await recarregar();
    } catch { avisar(texto.falhaEnviar); }
  });

  return <View style={styles.card}>
    <Snapshot peca={peca} texto={texto} />
    {aceitos.map(({ nome }) => <SecondaryButton key={nome} disabled={enviando}
      label={`${texto.baixar} · ${nome}`} onPress={() => { void baixar(nome); }} />)}
    {peca.revogadaEm ? null : <>
      <Text style={styles.body}>{texto.propor}</Text>
      <TextInput accessibilityLabel={texto.novosCanais} value={novos} onChangeText={setNovos}
        editable={!enviando} selectionColor={c.accentInk} style={styles.input} />
      <SecondaryButton disabled={enviando || !novos.trim()} label={enviando ? texto.enviando : texto.enviarProposta}
        onPress={() => { void propor(); }} />
    </>}
  </View>;
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 10 }, card: { backgroundColor: c.cardAlt, borderRadius: 12, padding: 12, gap: 8 },
    heading: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    body: { color: c.textSecondary, fontSize: 15 },
    checkbox: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
    input: {
      minHeight: 48, fontSize: 16, paddingHorizontal: 12, color: c.inputText,
      backgroundColor: c.inputBg, borderColor: c.inputBorder, borderWidth: 1, borderRadius: 10,
    },
  });
}
