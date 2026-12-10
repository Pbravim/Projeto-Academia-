import type { Avaliacao, PapelNoVinculo } from '@academia/contracts';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { generateId } from '../../shared/utils/generateId';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { camposMedida, camposTexto } from './avaliacaoFormulario';
import { EditarAvaliacao } from './EditarAvaliacao';
import { avaliacaoText } from './translations';

interface Props { api: AvaliacoesClient; vinculoId: string; papel: PapelNoVinculo }
type Consulta = { estado: 'carregando' } | { estado: 'erro' } | {
  estado: 'pronto'; avaliacoes: Avaliacao[]; atualizando?: boolean; atualizacaoFalhou?: boolean;
};

function mesclarAvaliacoes(atuais: Avaliacao[], recebidas: Avaliacao[], vistas: Map<string, number>): Avaliacao[] {
  return recebidas.map((recebida) => {
    const atual = atuais.find((item) => item.id === recebida.id);
    if (atual && atual.revisao > recebida.revisao) return atual;
    const vista = vistas.get(recebida.id);
    const confirmadaLocalmente = vista !== undefined && vista >= recebida.revisao;
    if (atual && atual.revisao === recebida.revisao && atual.correcaoNaoVista === false) {
      return { ...recebida, correcaoNaoVista: false };
    }
    return confirmadaLocalmente ? { ...recebida, correcaoNaoVista: false } : recebida;
  });
}

export function AvaliacoesVinculo({ api, vinculoId, papel }: Props) {
  const [aberto, setAberto] = useState(false);
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const titulo = papel === 'personal' ? text.avaliacoes : text.recebidas;
  return (
    <View style={styles.grupo}>
      <Alternar label={aberto ? text.fechar : titulo} aberto={aberto} onPress={() => setAberto(!aberto)} />
      {aberto ? <AvaliacoesConteudo key={`${vinculoId}/${papel}`} {...{ api, vinculoId, papel }} /> : null}
    </View>
  );
}

function AvaliacoesConteudo({ api, vinculoId, papel }: Props) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [tentativa, setTentativa] = useState(0);
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [selecao, setSelecao] = useState<{ avaliacao?: Avaliacao; corrigir?: boolean } | null>(null);
  const selecaoAtual = useRef(selecao);
  selecaoAtual.current = selecao;
  const revisoesVistas = useRef(new Map<string, number>());
  const [publicada, setPublicada] = useState<'publicada' | 'corrigida' | false>(false);
  const personal = papel === 'personal';

  useEffect(() => {
    let atual = true;
    setConsulta((anterior) => anterior.estado === 'pronto'
      ? { ...anterior, atualizando: true, atualizacaoFalhou: false }
      : { estado: 'carregando' });
    void api.listar(vinculoId, papel).then(
      (avaliacoes) => {
        if (!atual) return;
        setConsulta((anterior) => ({
          estado: 'pronto',
          avaliacoes: mesclarAvaliacoes(anterior.estado === 'pronto' ? anterior.avaliacoes : [], avaliacoes, revisoesVistas.current),
        }));
      },
      (erro: unknown) => {
        if (!atual) return;
        const acessoRevogado = erro instanceof AvaliacoesApiError && (erro.status === 403 || erro.status === 404);
        if (acessoRevogado && selecaoAtual.current) {
          setSelecao(null);
        }
        setConsulta((anterior) => acessoRevogado
          ? { estado: 'erro' }
          : anterior.estado === 'pronto'
            ? { ...anterior, atualizando: false, atualizacaoFalhou: true }
            : { estado: 'erro' });
      },
    );
    return () => { atual = false; };
  }, [api, papel, tentativa, vinculoId]);

  useEffect(() => {
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') setTentativa((n) => n + 1);
    });
    return () => assinatura.remove();
  }, []);

  function guardar(avaliacao: Avaliacao) {
    setConsulta((atual) => {
      if (atual.estado !== 'pronto') return atual;
      const lista = mesclarAvaliacoes(atual.avaliacoes, [avaliacao, ...atual.avaliacoes.filter((item) => item.id !== avaliacao.id)], revisoesVistas.current);
      lista.sort((a, b) => b.data.localeCompare(a.data) || a.id.localeCompare(b.id));
      return { estado: 'pronto', avaliacoes: lista };
    });
  }

  function confirmarVista(avaliacao: Avaliacao) {
    revisoesVistas.current.set(avaliacao.id, Math.max(revisoesVistas.current.get(avaliacao.id) ?? 1, avaliacao.revisao));
    guardar({ ...avaliacao, correcaoNaoVista: false });
  }

  if (selecao) {
    return <>
      {consulta.estado === 'pronto' && consulta.atualizando ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.atualizando}</Text> : null}
      {consulta.estado === 'pronto' && consulta.atualizacaoFalhou ? <>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text>
        <SecondaryButton label={text.repetir} onPress={() => {
          setTentativa((n) => n + 1);
        }} />
      </> : null}
      {consulta.estado === 'erro' ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text> : null}
      <EditarAvaliacao api={api} vinculoId={vinculoId} avaliacao={selecao.avaliacao} modoCorrecao={selecao.corrigir} onSalvar={guardar}
        onVoltar={() => setSelecao(null)}
        onPublicar={(avaliacao) => { guardar(avaliacao); setSelecao(null); setPublicada(selecao.corrigir ? 'corrigida' : 'publicada'); }} />
    </>;
  }
  if (consulta.estado === 'carregando') {
    return <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text>;
  }
  if (consulta.estado === 'erro') {
    return (
      <>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text>
        <SecondaryButton label={text.repetir} onPress={() => {
          setConsulta({ estado: 'carregando' });
          setTentativa((n) => n + 1);
        }} />
      </>
    );
  }
  return (
    <>
      {publicada ? <Text accessibilityLiveRegion="polite" style={styles.status}>{publicada === 'corrigida' ? text.correcaoConcluida : text.publicada}</Text> : null}
      {consulta.avaliacoes.length === 0 ? (
        <Text accessibilityLiveRegion="polite" style={styles.texto}>{personal ? text.vazias : text.vaziasAluno}</Text>
      ) : null}
      {consulta.atualizacaoFalhou ? <>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text>
        <SecondaryButton label={text.repetir} onPress={() => setTentativa((n) => n + 1)} />
      </> : null}
      {consulta.avaliacoes.map((avaliacao) => (
        <ItemAvaliacao key={avaliacao.id} avaliacao={avaliacao} api={api} papel={papel} onAtualizar={() => setTentativa((n) => n + 1)}
          onLida={() => confirmarVista(avaliacao)}
          onEditarRascunho={() => {
          setPublicada(false);
          setSelecao({ avaliacao });
        }} onCorrigir={() => { setPublicada(false); setSelecao({ avaliacao, corrigir: true }); }} />
      ))}
      {personal ? <SecondaryButton label={text.nova} onPress={() => { setPublicada(false); setSelecao({}); }} /> : null}
    </>
  );
}

function ItemAvaliacao({ avaliacao, api, papel, onEditarRascunho, onCorrigir, onAtualizar, onLida }: {
  avaliacao: Avaliacao; api: AvaliacoesClient; papel: PapelNoVinculo;
  onEditarRascunho: () => void; onCorrigir: () => void; onAtualizar: () => void; onLida: () => void;
}) {
  const styles = estilos(useTheme());
  const [aberto, setAberto] = useState(false);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [historico, setHistorico] = useState<import('@academia/contracts').RevisaoAvaliacao[] | null>(null);
  const [erroHistorico, setErroHistorico] = useState(false);
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const data = new Date(avaliacao.data).toLocaleDateString(locale, {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
  });
  if (!avaliacao.publicadaEm) {
    return <SecondaryButton label={`${text.rascunho} · ${data}`} onPress={onEditarRascunho} />;
  }
  async function alternarHistorico() {
    setHistoricoAberto(!historicoAberto);
    if (historico || historicoAberto) return;
    try { setHistorico(await api.historico(avaliacao.vinculoId, papel, avaliacao.id)); setErroHistorico(false); }
    catch { setErroHistorico(true); }
  }
  return (
    <>
      <Alternar label={`${text.avaliacao} · ${data}${avaliacao.correcaoNaoVista ? ` · ${text.correcaoPendente}` : ''}`}
        aberto={aberto} onPress={() => {
          const proximo = !aberto;
          setAberto(proximo);
          if (proximo && papel === 'aluno' && avaliacao.correcaoNaoVista) {
            void api.marcarVista(avaliacao.vinculoId, avaliacao.id, avaliacao.revisao).then(onLida, onAtualizar);
          }
        }} />
      {aberto ? <>
        <Detalhes avaliacao={avaliacao} api={api} vinculoId={avaliacao.vinculoId} papel={papel} />
        {papel === 'personal' ? <SecondaryButton label={text.corrigir} onPress={onCorrigir} /> : null}
        <SecondaryButton label={historicoAberto ? text.ocultarVersoes : text.versoesAnteriores} onPress={() => { void alternarHistorico(); }} />
        {erroHistorico ? <Text accessibilityRole="alert" style={styles.texto}>{text.erroHistorico}</Text> : null}
        {historicoAberto && historico ? historico.map((versao) => <View key={versao.revisao} style={styles.versao}>
          <Text style={styles.versaoTitulo}>
            {`${text.versao} ${versao.revisao} · ${text.corrigidaEm} ${new Date(versao.corrigidaEm).toLocaleDateString(locale, { timeZone: 'UTC' })}`}
          </Text>
          <Detalhes avaliacao={{ ...versao, id: avaliacao.id, vinculoId: avaliacao.vinculoId }}
            api={api} vinculoId={avaliacao.vinculoId} papel={papel} />
        </View>) : null}
      </> : null}
    </>
  );
}

function Detalhes({ avaliacao, api, vinculoId, papel }: {
  avaliacao: Avaliacao; api: AvaliacoesClient; vinculoId: string; papel: PapelNoVinculo;
}) {
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const styles = estilos(useTheme());
  const itens: ReactNode[] = [];
  for (const campo of camposTexto) {
    const valor = avaliacao[campo];
    if (valor) itens.push(<Dado key={campo} label={text[campo]} valor={valor} />);
  }
  for (const campo of camposMedida) {
    const valor = avaliacao[campo];
    if (valor !== undefined) {
      const unidade = campo === 'pesoKg' ? 'kg' : 'cm';
      itens.push(<Dado key={campo} label={text[campo]} valor={`${formatNumber(valor, locale)} ${unidade}`} />);
    }
  }
  avaliacao.circunferencias?.forEach(({ nome, valorCm }, i) => {
    itens.push(<Dado key={`circunferencia-${i}`} label={nome} valor={`${formatNumber(valorCm, locale)} cm`} />);
  });
  avaliacao.testes?.forEach(({ nome, resultado, unidade }, i) => {
    itens.push(<Dado key={`teste-${i}`} label={nome} valor={`${resultado} ${unidade}`} />);
  });
  return (
    <View style={styles.detalhes}>
      {itens.length ? itens : <Text style={styles.texto}>{text.dadosVazios}</Text>}
      {(avaliacao.fotos ?? []).map((foto, index) => (
        <FotoDaAvaliacao key={`${vinculoId}/${papel}/${avaliacao.id}/${foto.id}`} api={api} vinculoId={vinculoId}
          papel={papel} avaliacaoId={avaliacao.id} fotoId={foto.id} rotulo={`${text.foto} ${index + 1}`} />
      ))}
    </View>
  );
}

function FotoDaAvaliacao({ api, vinculoId, papel, avaliacaoId, fotoId, rotulo }: {
  api: AvaliacoesClient; vinculoId: string; papel: PapelNoVinculo; avaliacaoId: string; fotoId: string; rotulo: string;
}) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [aberta, setAberta] = useState(false);
  const [origem, setOrigem] = useState<string>();
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!aberta) return undefined;
    let vigente = true;
    let arquivo: File | undefined;
    const carregar = async () => {
      const midia = await api.abrirFoto(vinculoId, papel, avaliacaoId, fotoId);
      if (!vigente) return;
      if (midia.tipo !== 'image/jpeg' && midia.tipo !== 'image/png') throw new Error('Formato inválido');
      arquivo = new File(Paths.cache, `avaliacao-${generateId()}.${midia.tipo === 'image/png' ? 'png' : 'jpg'}`);
      arquivo.create();
      arquivo.write(midia.bytes);
      setOrigem(arquivo.uri);
      setErro(false);
    };
    setOrigem(undefined);
    setErro(false);
    void carregar().catch(() => { if (vigente) setErro(true); });
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') {
        vigente = false;
        setOrigem(undefined);
        setAberta(false);
      }
    });
    return () => {
      vigente = false;
      assinatura.remove();
      try { if (arquivo?.exists) arquivo.delete(); } catch { /* Cache temporário do sistema. */ }
    };
  }, [aberta, api, avaliacaoId, fotoId, papel, tentativa, vinculoId]);

  return (
    <>
      <SecondaryButton label={rotulo} onPress={() => setAberta(true)} />
      <Modal visible={aberta} animationType="fade" onRequestClose={() => setAberta(false)}>
        <SafeAreaView accessibilityViewIsModal style={styles.visualizador}>
          {origem ? <Image source={{ uri: origem }} accessibilityLabel={rotulo} contentFit="contain" cachePolicy="none"
            style={styles.foto} /> : null}
          {!origem && erro ? <Text accessibilityRole="alert" style={styles.texto}>{text.erroFotoLeitura}</Text> : null}
          {!origem && !erro ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text> : null}
          {!origem && erro ? <SecondaryButton label={text.repetir} onPress={() => setTentativa((n) => n + 1)} /> : null}
          <SecondaryButton label={text.fecharFoto} onPress={() => { setAberta(false); setOrigem(undefined); }} />
        </SafeAreaView>
      </Modal>
    </>
  );
}

function Dado({ label, valor }: { label: string; valor: string }) {
  const styles = estilos(useTheme());
  return (
    <View>
      <Text style={styles.status}>{label}</Text>
      <Text style={styles.texto}>{valor}</Text>
    </View>
  );
}

function Alternar({ label, aberto, onPress }: { label: string; aberto: boolean; onPress: () => void }) {
  const c = useTheme();
  const styles = estilos(c);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={onPress}
      style={({ pressed }) => [styles.botao, pressed ? { opacity: c.pressedOpacity } : null]}>
      <Text style={styles.botaoTexto}>{label}</Text>
    </Pressable>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 8 },
    detalhes: { gap: 8, padding: 12, backgroundColor: c.card, borderRadius: 12 },
    versao: { gap: 8 },
    versaoTitulo: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    visualizador: { flex: 1, justifyContent: 'center', gap: 16, padding: 20, backgroundColor: c.card },
    foto: { width: '100%', height: '70%' },
    texto: { color: c.textPrimary, fontSize: 15 },
    status: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    botao: {
      minHeight: 48, padding: 12, borderRadius: 14, borderWidth: 1.5,
      borderColor: c.textPrimary, alignItems: 'center', justifyContent: 'center',
    },
    botaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  });
}
