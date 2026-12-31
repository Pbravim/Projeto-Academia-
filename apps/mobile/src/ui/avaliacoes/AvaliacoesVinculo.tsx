import type { Avaliacao, PapelNoVinculo } from '@academia/contracts';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import type { Suspensao } from '../shared/suspensao';
import { useTheme } from '../shared/theme';

import { CompararAvaliacoes } from './CompararAvaliacoes';
import { DadosAvaliacao } from './DadosAvaliacao';
import { EditarAvaliacao } from './EditarAvaliacao';
import { FotoProtegida } from './FotoProtegida';
import { avaliacaoText } from './translations';

interface Props {
  api: AvaliacoesClient; vinculoId: string; papel: PapelNoVinculo;
  /** Modo de consulta da assinatura do personal, ou só deste vínculo: registrar e corrigir ficam desabilitados, com o motivo. */
  suspenso?: Suspensao;
}
type Consulta = { estado: 'carregando' } | { estado: 'erro' } | {
  estado: 'pronto'; avaliacoes: Avaliacao[]; atualizando?: boolean; atualizacaoFalhou?: boolean;
};

function mesclarAvaliacoes(atuais: Avaliacao[], recebidas: Avaliacao[], vistas: Map<string, number>): Avaliacao[] {
  return recebidas.map((recebida) => {
    const atual = atuais.find((item) => item.id === recebida.id);
    if (atual && atual.revisao > recebida.revisao) return atual;
    // Rascunhos têm sempre a revisão 1: uma lista pedida antes do último salvamento traz a versão anterior.
    if (atual && !recebida.publicadaEm && (atual.versaoDoRascunho ?? 0) > (recebida.versaoDoRascunho ?? 0)) return atual;
    const vista = vistas.get(recebida.id);
    const confirmadaLocalmente = vista !== undefined && vista >= recebida.revisao;
    if (atual && atual.revisao === recebida.revisao && atual.correcaoNaoVista === false) {
      return { ...recebida, correcaoNaoVista: false };
    }
    return confirmadaLocalmente ? { ...recebida, correcaoNaoVista: false } : recebida;
  });
}

export function AvaliacoesVinculo({ api, vinculoId, papel, suspenso }: Props) {
  const [aberto, setAberto] = useState(false);
  const [escolhaPendente, setEscolhaPendente] = useState(false);
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const titulo = papel === 'personal' ? text.avaliacoes : text.recebidas;
  return (
    <View style={styles.grupo}>
      <Alternar label={aberto ? text.fechar : titulo} aberto={aberto} desabilitado={escolhaPendente} onPress={() => setAberto(!aberto)} />
      {aberto ? <AvaliacoesConteudo key={`${vinculoId}/${papel}`} {...{ api, vinculoId, papel, suspenso }}
        onEscolhaPendente={setEscolhaPendente} /> : null}
    </View>
  );
}

function AvaliacoesConteudo({ api, vinculoId, papel, suspenso: motivoSuspensao = false, onEscolhaPendente }: Props & {
  onEscolhaPendente: (pendente: boolean) => void;
}) {
  const suspenso = Boolean(motivoSuspensao);
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [tentativa, setTentativa] = useState(0);
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [selecao, setSelecao] = useState<{ avaliacao?: Avaliacao; corrigir?: boolean } | null>(null);
  const selecaoAtual = useRef(selecao);
  selecaoAtual.current = selecao;
  const revisoesVistas = useRef(new Map<string, number>());
  const [publicada, setPublicada] = useState<'publicada' | 'corrigida' | false>(false);
  const [comparando, setComparando] = useState(false);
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
        anterior={consulta.estado === 'pronto' ? consulta.avaliacoes.find((item) => item.composicao?.sexo || item.composicao?.nascimento) : undefined}
        onEscolhaPendente={onEscolhaPendente}
        onVoltar={(salvamentoFalhou) => {
          setSelecao(null);
          if (salvamentoFalhou) setTentativa((n) => n + 1);
        }}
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
        <ItemAvaliacao key={avaliacao.id} avaliacao={avaliacao} api={api} papel={papel} suspenso={suspenso} onAtualizar={() => setTentativa((n) => n + 1)}
          onLida={() => confirmarVista(avaliacao)}
          onEditarRascunho={() => {
          setPublicada(false);
          setSelecao({ avaliacao });
        }} onCorrigir={() => { setPublicada(false); setSelecao({ avaliacao, corrigir: true }); }} />
      ))}
      {consulta.avaliacoes.filter((item) => item.publicadaEm).length >= 2 ? <>
        <SecondaryButton label={comparando ? text.fecharComparacao : text.comparar} onPress={() => setComparando(!comparando)} />
        {comparando ? <CompararAvaliacoes api={api} vinculoId={vinculoId} papel={papel}
          avaliacoes={consulta.avaliacoes.filter((item) => item.publicadaEm)} /> : null}
      </> : null}
      {personal ? <SecondaryButton label={text.nova} disabled={suspenso} onPress={() => { setPublicada(false); setSelecao({}); }} /> : null}
      {personal && suspenso ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text[motivoSuspensao === 'vinculo-em-consulta' ? 'suspensaVinculo' : 'suspensaAssinatura']}</Text> : null}
    </>
  );
}

function ItemAvaliacao({ avaliacao, api, papel, suspenso, onEditarRascunho, onCorrigir, onAtualizar, onLida }: {
  avaliacao: Avaliacao; api: AvaliacoesClient; papel: PapelNoVinculo; suspenso: boolean;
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
    return <SecondaryButton label={`${text.rascunho} · ${data}`} disabled={suspenso} onPress={onEditarRascunho} />;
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
        {papel === 'personal' ? <SecondaryButton label={text.corrigir} disabled={suspenso} onPress={onCorrigir} /> : null}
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
  const text = avaliacaoText[useLocale()];
  return (
    <DadosAvaliacao avaliacao={avaliacao}>
      {(avaliacao.fotos ?? []).map((foto, index) => (
        <FotoProtegida key={`${vinculoId}/${papel}/${avaliacao.id}/${foto.id}`} rotulo={`${text.foto} ${index + 1}${foto.pose ? ` · ${text.pose[foto.pose]}` : ''}`}
          carregar={() => api.abrirFoto(vinculoId, papel, avaliacao.id, foto.id)} />
      ))}
    </DadosAvaliacao>
  );
}

function Alternar({ label, aberto, desabilitado = false, onPress }: {
  label: string; aberto: boolean; desabilitado?: boolean; onPress: () => void;
}) {
  const c = useTheme();
  const styles = estilos(c);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto, disabled: desabilitado }} disabled={desabilitado}
      onPress={onPress}
      style={({ pressed }) => [styles.botao, pressed ? { opacity: c.pressedOpacity } : null]}>
      <Text style={styles.botaoTexto}>{label}</Text>
    </Pressable>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 8 },
    versao: { gap: 8 },
    versaoTitulo: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 15 },
    status: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    botao: {
      minHeight: 48, padding: 12, borderRadius: 14, borderWidth: 1.5,
      borderColor: c.textPrimary, alignItems: 'center', justifyContent: 'center',
    },
    botaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  });
}
