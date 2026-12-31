import type { DiaDaSemana, PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DIAS_SEMANA } from '../../domain/plano/entities/DiaSemana';
import { OBJETIVOS_BLOCO, REGRAS_PROGRESSAO } from '../../domain/plano/entities/Plano';
import type { RelatoriosCicloClient } from '../../infrastructure/plano/RelatoriosCicloApi';
import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { PosicaoDoAlunoObrigatoriaError, PrescricoesApiError, vinculoEmConsulta } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';

import { EscolhaDaPosicaoDoAluno } from './EscolhaDaPosicaoDoAluno';
import {
  type BlocoEmRascunho, blocoNovo, lerPlano, MAXIMO_BLOCOS, type PlanoEmRascunho, rascunhoDoPlano, totalDeSemanas,
} from './planoPrescritoModel';
import {
  type EscolhaDaPosicao, mudancasNosBlocos, posicaoEscolhida, posicaoSugerida, type SituacaoDoAluno, situacaoDoAluno,
} from './posicaoDoAlunoModel';
import { CampoPrescricao, CarregandoPrescricao, FalhaPrescricao, usePrescricaoUi } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

type Api = Pick<PrescricoesApi, 'publicarPlano' | 'atualizarPlano' | 'planosPublicados'>;

interface Props {
  api: Api;
  vinculoId: string;
  /** Fichas do vínculo; só as disponíveis entram nos dias do plano. */
  fichas: PrescricaoRecebida[];
  /**
   * Relatórios de ciclo do aluno, de onde sai a posição atual dele. Com ele, a versão nova que mexe
   * nos blocos pede onde o aluno continua (issue #254).
   */
  relatorios?: Pick<RelatoriosCicloClient, 'recebidos'>;
}

/**
 * Plano em blocos do personal para o aluno (P3). Fica fechado até o personal abrir: só então
 * consulta os planos já publicados para o vínculo.
 */
export function PublicarPlanoPrescrito(props: Props) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return aberto ? <PlanosDoVinculo {...props} fechar={() => setAberto(false)} />
    : <SecondaryButton label={texto.planoEmBlocos} onPress={() => setAberto(true)} />;
}

function PlanosDoVinculo({ api, vinculoId, fichas, relatorios, fechar }: Props & { fechar: () => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.planosPublicados(vinculoId), [api, vinculoId]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const [edicao, setEdicao] = useState<{ plano?: PlanoPrescritoRecebido }>();
  const [publicado, setPublicado] = useState(false);
  const disponiveis = fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);

  if (edicao) {
    return <EditorDoPlano api={api} vinculoId={vinculoId} fichas={disponiveis} plano={edicao.plano} relatorios={relatorios}
      cancelar={() => setEdicao(undefined)}
      concluir={() => { setEdicao(undefined); setPublicado(true); recarregar(); }} />;
  }
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.planoEmBlocos}</Text>
      <Text style={estilos.texto}>{texto.planoEmBlocosDica}</Text>
      {publicado ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.planoPublicado}</Text> : null}
      {resultado.estado === 'carregando' ? <CarregandoPrescricao /> : null}
      {resultado.estado === 'erro' ? <FalhaPrescricao repetir={recarregar} /> : null}
      {resultado.estado === 'pronto' && !resultado.dados.length ? <Text style={estilos.texto}>{texto.nenhumPlanoPublicado}</Text> : null}
      {resultado.estado === 'pronto' ? resultado.dados.map((plano) => (
        <View key={plano.id} style={estilos.grupo}>
          <ResumoDoPlanoPrescrito plano={plano} />
          <SecondaryButton label={`${texto.editarPlano} · ${plano.nome}`} onPress={() => { setPublicado(false); setEdicao({ plano }); }} />
        </View>
      )) : null}
      {disponiveis.length ? <SecondaryButton label={texto.montarPlano} onPress={() => { setPublicado(false); setEdicao({}); }} />
        : <Text style={estilos.texto}>{texto.semPlanoSemFichas}</Text>}
      <SecondaryButton label={texto.fechar} onPress={fechar} />
    </ContentCard>
  );
}

/** O plano publicado em texto: versão, cada bloco com objetivo, duração e regra, e os dias que têm ficha. */
export function ResumoDoPlanoPrescrito({ plano }: { plano: PlanoPrescritoRecebido }) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const total = totalDeSemanas(plano.blocos);
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{plano.nome}</Text>
      <Text style={estilos.texto}>
        {[`${texto.versao} ${plano.versao}`, total == null ? '' : t('plano.editor.semanas', { count: total })].filter(Boolean).join(' · ')}
      </Text>
      {plano.blocos.map((bloco, indice) => (
        // Blocos publicados não têm id: a posição no plano é a identidade.
        <View key={`bloco-${indice}`} style={estilos.grupo}>
          <Text style={estilos.texto}>{[
            bloco.nome, t(`plano.editor.objetivo.${bloco.objetivo}`),
            bloco.semanas == null ? t('plano.editor.semFim') : t('plano.editor.semanas', { count: bloco.semanas }),
            t(`plano.editor.regra.${bloco.regra}`),
          ].join(' · ')}</Text>
          {bloco.dias.filter(({ prescricaoId }) => prescricaoId).map((dia) => (
            <Text key={dia.dia} style={estilos.texto}>
              {[t(`treinos.plano.dia.${dia.dia}`), dia.nome ?? '', dia.indisponivel ? texto.fichaIndisponivelNoPlano : ''].filter(Boolean).join(' · ')}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A posição atual do aluno no plano em edição; só consulta quando há plano publicado. */
function useSituacaoDoAluno(relatorios: Props['relatorios'], vinculoId: string, plano: PlanoPrescritoRecebido | undefined): SituacaoDoAluno {
  const consultar = useCallback(
    async () => relatorios && plano ? situacaoDoAluno(await relatorios.recebidos(vinculoId), plano.id, new Date(), plano) : null,
    [relatorios, vinculoId, plano],
  );
  const { resultado } = useConsultaPrescricao(consultar);
  if (resultado.estado === 'carregando') return { tipo: 'consultando' };
  return resultado.estado === 'pronto' && resultado.dados ? resultado.dados : { tipo: 'falha' };
}

function EditorDoPlano({ api, vinculoId, fichas, plano, relatorios, cancelar, concluir }: {
  api: Api; vinculoId: string; fichas: PrescricaoRecebida[]; plano?: PlanoPrescritoRecebido; relatorios?: Props['relatorios'];
  cancelar: () => void; concluir: () => void;
}) {
  const { texto, estilos, tema } = usePrescricaoUi();
  const t = useT();
  const opcoes = useMemo(() => estilosDasOpcoes(tema), [tema]);
  const nomeDoBloco = t('plano.editor.bloco', { n: '' }).trim();
  const [rascunho, setRascunho] = useState<PlanoEmRascunho>(() => plano ? rascunhoDoPlano(plano) : { nome: '', blocos: [blocoNovo(1, nomeDoBloco)] });
  const [escolha, setEscolha] = useState<{ chave: string; dia: DiaDaSemana }>();
  const [estado, setEstado] = useState<'enviando' | 'erro' | 'mudou' | 'consulta'>();
  // A API compara os blocos sem a identidade que a tela tem: quando ela pede a posição, a escolha abre mesmo assim.
  // Os blocos que a API recusou pedindo a posição; mexeu neles, o pedido deixa de valer.
  const [blocosRecusados, setBlocosRecusados] = useState<BlocoEmRascunho[] | null>(null);
  const [tentou, setTentou] = useState(false);
  const id = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);
  const enviando = estado === 'enviando';
  const lido = lerPlano(rascunho, fichas.map((ficha) => ficha.id));
  const situacao = useSituacaoDoAluno(relatorios, vinculoId, plano);
  const mudancas = plano && relatorios ? mudancasNosBlocos(plano, rascunho) : [];
  // Sem toque do personal vale a sugestão (a posição atual, quando ainda faz sentido); senão, nada escolhido.
  const [escolhaDoPersonal, setEscolhaDoPersonal] = useState<EscolhaDaPosicao | null>(null);
  const escolhaDaPosicao = escolhaDoPersonal ?? (plano ? posicaoSugerida(situacao, plano, rascunho) : null);
  const servidorPediu = blocosRecusados === rascunho.blocos;
  const pedePosicao = servidorPediu || mudancas.length > 0;
  const posicao = pedePosicao ? posicaoEscolhida(escolhaDaPosicao, rascunho) : null;
  const faltaPosicao = pedePosicao && !posicao;

  const mudar = (alterar: (atual: PlanoEmRascunho) => PlanoEmRascunho) => {
    // Conteúdo novo é pedido novo: o id da tentativa anterior não vale mais.
    id.current = undefined;
    setEstado(undefined);
    setRascunho(alterar);
  };
  const mudarBloco = (chave: string, campos: Partial<BlocoEmRascunho>) =>
    mudar((atual) => ({ ...atual, blocos: atual.blocos.map((bloco) => bloco.chave === chave ? { ...bloco, ...campos } : bloco) }));

  const publicar = async () => {
    setTentou(true);
    if (emEnvio.current || typeof lido === 'string' || faltaPosicao) return;
    emEnvio.current = true;
    setEstado('enviando');
    try {
      if (plano) await api.atualizarPlano(plano.id, { ...lido, versaoBase: plano.versao, ...(posicao ? { posicaoDoAluno: posicao } : {}) });
      else await api.publicarPlano({ ...lido, id: id.current ??= generateId(), vinculoId });
      concluir();
    } catch (erro) {
      if (erro instanceof PosicaoDoAlunoObrigatoriaError) {
        setBlocosRecusados(rascunho.blocos);
        setEstado(undefined);
      } else {
        setEstado(vinculoEmConsulta(erro) ? 'consulta' : erro instanceof PrescricoesApiError && erro.status === 409 ? 'mudou' : 'erro');
      }
    } finally {
      emEnvio.current = false;
    }
  };

  const opcao = (chave: string, rotulo: string, nomeAcessivel: string, selecionada: boolean, aoTocar: () => void) => (
    <Pressable key={chave} testID={chave} accessibilityRole="button" accessibilityLabel={nomeAcessivel}
      accessibilityState={{ selected: selecionada, disabled: enviando }} disabled={enviando} onPress={aoTocar}
      style={[opcoes.opcao, selecionada ? opcoes.opcaoSelecionada : null]}>
      <Text style={[opcoes.rotulo, selecionada ? opcoes.rotuloSelecionado : null]}>{rotulo}</Text>
    </Pressable>
  );

  const blocoDaEscolha = escolha ? rascunho.blocos.find((bloco) => bloco.chave === escolha.chave) : undefined;
  if (escolha && blocoDaEscolha) {
    const escolher = (prescricaoId: string | null) => {
      mudarBloco(escolha.chave, { dias: { ...blocoDaEscolha.dias, [escolha.dia]: prescricaoId } });
      setEscolha(undefined);
    };
    return (
      <ContentCard>
        <Text accessibilityRole="header" style={estilos.titulo}>{`${blocoDaEscolha.nome} · ${t(`treinos.plano.dia.${escolha.dia}`)}`}</Text>
        <SecondaryButton label={texto.diaDescanso} onPress={() => escolher(null)} />
        {fichas.map((ficha) => <SecondaryButton key={ficha.id} label={ficha.nome} onPress={() => escolher(ficha.id)} />)}
        <SecondaryButton label={texto.voltar} onPress={() => setEscolha(undefined)} />
      </ContentCard>
    );
  }

  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{plano ? `${texto.editarPlano} · ${plano.nome}` : texto.montarPlano}</Text>
      <CampoPrescricao label={texto.nomePlano} value={rascunho.nome} maxLength={120} editable={!enviando}
        onChangeText={(nome) => mudar((atual) => ({ ...atual, nome }))} />
      {rascunho.blocos.map((bloco, indice) => {
        const rotulo = t('plano.editor.bloco', { n: indice + 1 });
        return (
          <View key={bloco.chave} style={estilos.grupo}>
            <Text accessibilityRole="header" style={estilos.titulo}>{rotulo}</Text>
            <CampoPrescricao label={t('plano.editor.nomeBloco')} accessibilityLabel={`${rotulo} · ${t('plano.editor.nomeBloco')}`}
              value={bloco.nome} maxLength={120} editable={!enviando} onChangeText={(nome) => mudarBloco(bloco.chave, { nome })} />
            <Text style={estilos.texto}>{t('plano.editor.objetivoLabel')}</Text>
            <View style={opcoes.linha}>
              {OBJETIVOS_BLOCO.map((objetivo) => opcao(`${bloco.chave}-objetivo-${objetivo}`, t(`plano.editor.objetivo.${objetivo}`),
                `${rotulo} · ${t('plano.editor.objetivoLabel')} · ${t(`plano.editor.objetivo.${objetivo}`)}`,
                bloco.objetivo === objetivo, () => mudarBloco(bloco.chave, { objetivo })))}
            </View>
            <CampoPrescricao label={texto.duracaoBloco} accessibilityLabel={`${rotulo} · ${texto.duracaoBloco}`}
              value={bloco.semanas} maxLength={2} keyboardType="number-pad" editable={!enviando}
              onChangeText={(semanas) => mudarBloco(bloco.chave, { semanas })} />
            <Text style={estilos.texto}>{t('plano.editor.regraLabel')}</Text>
            <View style={opcoes.linha}>
              {REGRAS_PROGRESSAO.map((regra) => opcao(`${bloco.chave}-regra-${regra}`, t(`plano.editor.regra.${regra}`),
                `${rotulo} · ${t('plano.editor.regraLabel')} · ${t(`plano.editor.regra.${regra}`)}`,
                bloco.regra === regra, () => mudarBloco(bloco.chave, { regra })))}
            </View>
            {DIAS_SEMANA.map((dia) => {
              const nome = fichas.find((ficha) => ficha.id === bloco.dias[dia])?.nome ?? texto.diaDescanso;
              return <SecondaryButton key={dia} label={`${rotulo} · ${t(`treinos.plano.dia.${dia}`)} · ${nome}`} disabled={enviando}
                onPress={() => setEscolha({ chave: bloco.chave, dia })} />;
            })}
            {rascunho.blocos.length > 1 ? <SecondaryButton label={`${texto.removerBloco} · ${rotulo}`} disabled={enviando}
              onPress={() => mudar((atual) => ({ ...atual, blocos: atual.blocos.filter((item) => item.chave !== bloco.chave) }))} /> : null}
          </View>
        );
      })}
      {rascunho.blocos.length < MAXIMO_BLOCOS ? <SecondaryButton label={t('plano.editor.adicionarBloco')} disabled={enviando}
        onPress={() => mudar((atual) => ({ ...atual, blocos: [...atual.blocos, blocoNovo(atual.blocos.length + 1, nomeDoBloco)] }))} /> : null}
      {servidorPediu ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.posicaoDoAluno.obrigatoria}</Text> : null}
      {pedePosicao ? <EscolhaDaPosicaoDoAluno situacao={situacao} mudancas={mudancas} blocos={rascunho.blocos} escolha={escolhaDaPosicao}
        desabilitado={enviando} opcoes={opcoes} escolher={(nova) => { setEstado(undefined); setEscolhaDoPersonal(nova); }} /> : null}
      {tentou && faltaPosicao ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.posicaoDoAluno.erro}</Text> : null}
      {tentou && typeof lido === 'string' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroPlano[lido]}</Text> : null}
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroPublicarPlano}</Text> : null}
      {estado === 'consulta' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroVinculoEmConsulta}</Text> : null}
      {estado === 'mudou' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.planoMudou}</Text> : null}
      <PrimaryButton label={enviando ? texto.publicandoPlano : plano ? texto.publicarVersaoPlano : texto.publicarPlano}
        disabled={enviando} onPress={() => { void publicar(); }} />
      <SecondaryButton label={texto.cancelarEdicao} disabled={enviando} onPress={cancelar} />
    </ContentCard>
  );
}

function estilosDasOpcoes(tema: ReturnType<typeof usePrescricaoUi>['tema']) {
  return StyleSheet.create({
    linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    opcao: {
      minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, justifyContent: 'center',
      borderColor: tema.inputBorder, backgroundColor: tema.inputBg,
    },
    opcaoSelecionada: { borderColor: tema.accent, backgroundColor: tema.accent },
    rotulo: { color: tema.inputText, fontSize: 15, fontWeight: '700' },
    rotuloSelecionado: { color: tema.accentText },
  });
}
