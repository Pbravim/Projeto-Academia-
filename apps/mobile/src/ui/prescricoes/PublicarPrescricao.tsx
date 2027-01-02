import type { ExercicioDePrescricao, FichaPropostaIa, PrescricaoRecebida, VinculoPublicavel } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { semSeriesNemRepeticoes } from '../../application/prescricoes/semSeriesNemRepeticoes';
import type { RelatoriosCicloClient } from '../../infrastructure/plano/RelatoriosCicloApi';
import { DadosDaFichaNaoAceitosError, FormatoMidiaPrescritaError, type PrescricoesApi, vinculoEmConsulta } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { type AvaliacaoIaClient, AvaliarTreinoIa } from '../ia-treino/AvaliarTreinoIa';
import { type GeracaoIaClient, GerarTreinoIa } from '../ia-treino/GerarTreinoIa';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';

import { dadosParaEditar, lerDados, semApagarOVazio } from './dadosDaFicha';
import { EditarDadosDaFicha } from './EditarDadosDaFicha';
import { EscolherModeloPrescricao, type Modelos } from './EscolherModeloPrescricao';
import {
  AvisoSemSeries, CampoPrescricao, CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, ResumoFicha, usePrescricaoUi,
} from './PrescricaoUi';
import { ProporPlanoSemanal } from './ProporPlanoSemanal';
import { PublicarPlanoPrescrito } from './PublicarPlanoPrescrito';
import {
  EditarRecomendacoes, lerRecomendacoes, podeAgruparComAnterior, preencherRecomendacoes, removerDoRascunho,
} from './RecomendacoesPrescricao';
import { useConsultaPrescricao } from './useConsultaPrescricao';

type Api = Pick<PrescricoesApi, 'vinculosPublicaveis' | 'doVinculo' | 'catalogo' | 'publicar' | 'atualizar' | 'retirar' | 'enviarProposta'
  | 'publicarPlano' | 'atualizarPlano' | 'planosPublicados'>;

interface Dependencias {
  api: Api; modelos?: Modelos; ia?: GeracaoIaClient; avaliacaoIa?: AvaliacaoIaClient;
  /** Relatórios de ciclo que os alunos compartilham: a posição atual deles ao publicar uma versão do plano. */
  relatorios?: Pick<RelatoriosCicloClient, 'recebidos'>;
}

export function PublicarPrescricao({ api, modelos, ia, avaliacaoIa, relatorios }: Dependencias) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <SecondaryButton label={texto.publicar} onPress={() => setAberto(true)} />
      {aberto ? (
        <PrescricaoModal titulo={texto.publicar} onClose={() => setAberto(false)}>
          <EscolherVinculo api={api} modelos={modelos} ia={ia} avaliacaoIa={avaliacaoIa} relatorios={relatorios} />
        </PrescricaoModal>
      ) : null}
    </>
  );
}

function EscolherVinculo({ api, modelos, ia, avaliacaoIa, relatorios }: Dependencias) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.vinculosPublicaveis(), [api]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const [vinculo, setVinculo] = useState<VinculoPublicavel>();
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  if (vinculo) {
    return (
      <>
        <SecondaryButton label={texto.voltar} onPress={() => setVinculo(undefined)} />
        <FormularioPrescricao api={api} modelos={modelos} ia={ia} avaliacaoIa={avaliacaoIa} relatorios={relatorios} vinculo={vinculo} />
      </>
    );
  }
  if (resultado.dados.length === 0) return <Text style={estilos.texto}>{texto.nenhumAluno}</Text>;
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.escolherAluno}</Text>
      {resultado.dados.map((item) => {
        const nome = item.aluno.nome === item.emailAluno ? item.aluno.nome : `${item.aluno.nome} · ${item.emailAluno}`;
        // Vínculo em consulta pela redução (#111): aparece, mas não recebe ficha nova.
        return <SecondaryButton key={item.id} disabled={item.emConsulta} label={item.emConsulta ? `${nome} · ${texto.alunoEmConsulta}` : nome}
          onPress={() => setVinculo(item)} />;
      })}
      {resultado.dados.some((item) => item.emConsulta) ? <Text style={estilos.texto}>{texto.avisoAlunosEmConsulta}</Text> : null}
    </>
  );
}

function FormularioPrescricao({ api, modelos, ia, avaliacaoIa, relatorios, vinculo }: Dependencias & { vinculo: VinculoPublicavel }) {
  const { texto, estilos } = usePrescricaoUi();
  const [edicao, setEdicao] = useState<PrescricaoRecebida>();
  const [revision, setRevision] = useState(0);
  const [atualizada, setAtualizada] = useState(false);
  const [iaAberta, setIaAberta] = useState(false);
  const [avaliacaoAberta, setAvaliacaoAberta] = useState(false);
  // A última lista lida diz à avaliação por IA como a ficha fica; é descartada quando uma aprovação a envelhece.
  const fichasLidas = useRef<PrescricaoRecebida[] | undefined>(undefined);
  const guardarFichas = useCallback((fichas: PrescricaoRecebida[]) => { fichasLidas.current = fichas; }, []);
  const consultarFichas = useCallback(async () => fichasLidas.current ?? api.doVinculo(vinculo.id), [api, vinculo.id]);
  const aoPublicar = () => {
    setRevision((valor) => valor + 1);
    if (edicao) {
      setAtualizada(true);
      setEdicao(undefined);
    }
  };
  return (
    <>
      {edicao ? <SecondaryButton label={texto.cancelarEdicao} onPress={() => setEdicao(undefined)} /> : null}
      {/* A proposta da IA (#135) é revisada e publicada pelo mesmo editor; aqui nada é publicado sozinho. */}
      {ia && !edicao && !avaliacaoAberta ? <GerarTreinoIa ia={ia} vinculoId={vinculo.id} aberto={iaAberta} abrir={setIaAberta} enviarPlano={(dados) => api.enviarProposta(dados)}
        editor={(rascunho, publicada) => <EditorPrescricao api={api} vinculo={vinculo} rascunho={rascunho}
          aoPublicar={(ficha) => { aoPublicar(); if (ficha) publicada(ficha); }} />} /> : null}
      {/* A avaliação da IA (#136) só altera uma ficha quando o personal aprova a proposta; a lista abaixo recarrega para mostrar a nova versão. */}
      {avaliacaoIa && !edicao && !iaAberta ? <AvaliarTreinoIa ia={avaliacaoIa} vinculoId={vinculo.id} aberto={avaliacaoAberta} abrir={setAvaliacaoAberta}
        consultarFichas={consultarFichas} aoAlterarFicha={() => {
          fichasLidas.current = undefined;
          setRevision((valor) => valor + 1);
        }} /> : null}
      {/* Com a geração ou a avaliação por IA aberta, o editor em branco sai da tela: fica um fluxo só. */}
      {(iaAberta || avaliacaoAberta) && !edicao ? null
        : <EditorPrescricao key={edicao?.id ?? 'nova'} api={api} modelos={modelos} vinculo={vinculo} edicao={edicao} aoPublicar={aoPublicar} />}
      {!edicao && atualizada ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.novaVersaoPublicada}</Text> : null}
      {!edicao ? <FichasPublicadas key={revision} api={api} aoCarregar={guardarFichas} relatorios={relatorios} vinculoId={vinculo.id} editar={(ficha) => {
        setAtualizada(false);
        setEdicao(ficha);
      }} /> : null}
    </>
  );
}

function EditorPrescricao({ api, modelos, vinculo, edicao, rascunho, aoPublicar }: {
  api: Api; modelos?: Modelos; vinculo: VinculoPublicavel; edicao?: PrescricaoRecebida;
  /** Conteúdo inicial de uma ficha nova, ainda não publicada (proposta da IA). */
  rascunho?: FichaPropostaIa;
  aoPublicar: (ficha?: PrescricaoRecebida) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const locale = useLocale();
  const inicial = edicao ?? rascunho ?? { nome: '', exercicios: [] };
  const [nome, setNome] = useState(inicial.nome);
  const [dados, setDados] = useState(() => dadosParaEditar(inicial, locale));
  const [selecionados, setSelecionados] = useState<ExercicioDePrescricao[]>(inicial.exercicios);
  const [parametros, setParametros] = useState(() => preencherRecomendacoes(inicial.exercicios));
  const [instrucoes, setInstrucoes] = useState(() => Object.fromEntries(
    inicial.exercicios.map(({ id, instrucoes: valor }) => [id, valor ?? '']),
  ));
  const [escolhendoModelo, setEscolhendoModelo] = useState(false);
  const [estado, setEstado] = useState<'revisar' | 'enviando' | 'erro' | 'erroMidia' | 'erroVinculoEmConsulta' | 'erroServidorSemDadosDaFicha' | 'publicada'>();
  const tentativa = useRef<ReturnType<typeof generateId> | undefined>(undefined);
  const emEnvio = useRef(false);
  const enviando = estado === 'enviando';
  const recomendacoes = lerRecomendacoes(selecionados, parametros);
  const dadosLidos = lerDados(dados, locale);

  const editar = () => {
    tentativa.current = undefined;
    setEstado(undefined);
  };

  const semSeries = recomendacoes ? selecionados.filter(({ id }) =>
    semSeriesNemRepeticoes(recomendacoes.find(({ exercicioId }) => exercicioId === id))) : [];

  const publicar = async (assimMesmo = false) => {
    if (emEnvio.current || !recomendacoes || !dadosLidos) return;
    // Não bloqueia: só diz o que falta antes de enviar.
    if (!assimMesmo && semSeries.length) {
      setEstado('revisar');
      return;
    }
    emEnvio.current = true;
    setEstado('enviando');
    tentativa.current ??= generateId();
    try {
      const conteudo = { nome: nome.trim(), ...semApagarOVazio(dadosLidos, edicao), exercicioIds: selecionados.map(({ id }) => id),
        ...(recomendacoes.length ? { recomendacoes } : {}), ...detalhesComInstrucoes(selecionados, instrucoes) };
      const ficha = edicao ? await api.atualizar(edicao.id, { ...conteudo, versaoBase: edicao.versao })
        : await api.publicar({ ...conteudo, id: tentativa.current, vinculoId: vinculo.id });
      setNome('');
      setDados({});
      setSelecionados([]);
      setParametros({});
      setInstrucoes({});
      tentativa.current = undefined;
      setEstado('publicada');
      aoPublicar(ficha);
    } catch (erro) {
      setEstado(estadoDaFalha(erro));
    } finally {
      emEnvio.current = false;
    }
  };

  if (modelos && escolhendoModelo) {
    return <EscolherModeloPrescricao modelos={modelos} cancelar={() => setEscolhendoModelo(false)}
      aplicar={(nomeModelo, exercicios) => {
        editar();
        setNome(nomeModelo);
        setSelecionados(exercicios);
        setParametros(preencherRecomendacoes(exercicios));
        setInstrucoes({});
        setEscolhendoModelo(false);
      }} />;
  }

  return (
    <>
      <Text style={estilos.titulo}>{texto.aluno} · {vinculo.aluno.nome}</Text>
      {modelos && !edicao ? <SecondaryButton label={texto.usarModelo} disabled={enviando}
        onPress={() => setEscolhendoModelo(true)} /> : null}
      <CampoPrescricao label={texto.nomeFicha} value={nome} maxLength={120} editable={!enviando}
        onChangeText={(valor) => { editar(); setNome(valor); }} />
      <EditarDadosDaFicha dados={dados} bloqueado={enviando} mudar={(campos) => { editar(); setDados((atual) => ({ ...atual, ...campos })); }} />
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.selecionados}</Text>
      {selecionados.map((exercicio, indice) => (
        <View key={exercicio.id} style={estilos.grupo}>
          <EditarRecomendacoes exercicio={exercicio} valores={parametros[exercicio.id]} bloqueado={enviando}
            podeAgrupar={podeAgruparComAnterior(selecionados, indice)}
            alterar={(campo, valor) => {
              editar();
              setParametros((atual) => ({ ...atual, [exercicio.id]: { ...atual[exercicio.id], [campo]: valor } }));
            }} />
          {exercicio.proprio ? <CampoPrescricao label={texto.instrucoesExercicio}
            accessibilityLabel={`${exercicio.nome} · ${texto.instrucoesExercicio}`}
            value={instrucoes[exercicio.id] ?? ''} editable={!enviando} maxLength={2000} multiline
            onChangeText={(valor) => { editar(); setInstrucoes((atual) => ({ ...atual, [exercicio.id]: valor })); }} /> : null}
          <SecondaryButton disabled={enviando} label={`${texto.remover} · ${exercicio.nome}`}
            onPress={() => {
              editar();
              setSelecionados((itens) => itens.filter((item) => item.id !== exercicio.id));
              setParametros((atual) => removerDoRascunho(selecionados, atual, exercicio.id));
              setInstrucoes((atual) => ({ ...atual, [exercicio.id]: '' }));
            }} />
        </View>
      ))}
      <CatalogoPrescricao
        api={api}
        desabilitado={enviando || selecionados.length >= 50}
        selecionados={selecionados}
        selecionar={(item) => {
          editar();
          setSelecionados((itens) => itens.some(({ id }) => id === item.id) ? itens : [...itens, item]);
        }}
      />
      {estado === 'revisar' ? (
        <AvisoSemSeries exercicios={semSeries} voltar={() => setEstado(undefined)} publicarAssimMesmo={() => { void publicar(true); }} />
      ) : (
        <PrimaryButton label={enviando ? texto.publicando : edicao ? texto.publicarVersao : texto.publicar}
          disabled={enviando || !nome.trim() || selecionados.length === 0 || !recomendacoes || !dadosLidos}
          onPress={() => { void publicar(); }} />
      )}
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroPublicar}</Text> : null}
      {estado === 'erroMidia' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroMidia}</Text> : null}
      {estado === 'erroServidorSemDadosDaFicha' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroServidorSemDadosDaFicha}</Text> : null}
      {estado === 'erroVinculoEmConsulta' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroVinculoEmConsulta}</Text> : null}
      {recomendacoes === null ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroRecomendacoes}</Text> : null}
      {estado === 'publicada' ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.publicada}</Text> : null}
    </>
  );
}

function estadoDaFalha(erro: unknown) {
  if (erro instanceof FormatoMidiaPrescritaError) return 'erroMidia';
  if (erro instanceof DadosDaFichaNaoAceitosError) return 'erroServidorSemDadosDaFicha';
  return vinculoEmConsulta(erro) ? 'erroVinculoEmConsulta' : 'erro';
}

function detalhesComInstrucoes(exercicios: ExercicioDePrescricao[], instrucoes: Record<string, string>) {
  const detalhesExercicios = exercicios.flatMap(({ id }) => {
    const valor = instrucoes[id]?.trim();
    return valor ? [{ exercicioId: id, instrucoes: valor }] : [];
  });
  return detalhesExercicios.length ? { detalhesExercicios } : {};
}

function CatalogoPrescricao({ api, selecionados, desabilitado, selecionar }: {
  api: Api; selecionados: ExercicioDePrescricao[]; desabilitado: boolean; selecionar: (item: ExercicioDePrescricao) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [termo, setTermo] = useState('');
  const [busca, setBusca] = useState<string>();
  return (
    <ContentCard>
      <CampoPrescricao label={texto.nomeExercicio} value={termo} maxLength={120} onChangeText={setTermo}
        onSubmitEditing={() => setBusca(termo.trim())} returnKeyType="search" />
      <SecondaryButton label={texto.buscar} onPress={() => setBusca(termo.trim())} />
      <Text style={estilos.texto}>{texto.sincronizarExerciciosProprios}</Text>
      {busca !== undefined ? (
        <ResultadosCatalogo key={busca} {...{ api, busca, selecionados, desabilitado, selecionar }} />
      ) : null}
      {selecionados.length > 0 ? <Text style={estilos.texto}>{selecionados.length}/50</Text> : null}
    </ContentCard>
  );
}

function ResultadosCatalogo({ api, busca, selecionados, desabilitado, selecionar }: {
  api: Api; busca: string; selecionados: ExercicioDePrescricao[];
  desabilitado: boolean; selecionar: (item: ExercicioDePrescricao) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.catalogo(busca), [api, busca]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  if (resultado.estado === 'carregando') return <CarregandoPrescricao />;
  if (resultado.estado === 'erro') return <FalhaPrescricao repetir={recarregar} />;
  if (!resultado.dados.length) return <Text style={estilos.texto}>{texto.nenhumExercicio}</Text>;
  return (
    <View style={estilos.grupo}>
      {resultado.dados.map((item) => (
        <SecondaryButton key={item.id} label={`${texto.adicionar} · ${item.nome}${item.proprio ? ` · ${texto.exercicioProprio}` : ''}`}
          disabled={desabilitado || selecionados.some(({ id }) => id === item.id)} onPress={() => selecionar(item)} />
      ))}
    </View>
  );
}

function FichasPublicadas({ api, relatorios, vinculoId, editar, aoCarregar }: {
  api: Api; relatorios?: Dependencias['relatorios']; vinculoId: string; editar: (ficha: PrescricaoRecebida) => void;
  aoCarregar: (fichas: PrescricaoRecebida[]) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.doVinculo(vinculoId), [api, vinculoId]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  useEffect(() => {
    if (resultado.estado === 'pronto') aoCarregar(resultado.dados);
  }, [resultado, aoCarregar]);
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.publicadas}</Text>
      {resultado.estado === 'carregando' ? <CarregandoPrescricao /> : null}
      {resultado.estado === 'erro' ? <FalhaPrescricao repetir={recarregar} /> : null}
      {resultado.estado === 'pronto' ? <ProporPlanoSemanal vinculoId={vinculoId} fichas={resultado.dados}
        enviar={(dados) => api.enviarProposta(dados)} /> : null}
      {resultado.estado === 'pronto' ? <PublicarPlanoPrescrito api={api} vinculoId={vinculoId} fichas={resultado.dados} relatorios={relatorios} /> : null}
      {resultado.estado === 'pronto' && !resultado.dados.length ? <Text style={estilos.texto}>{texto.nenhumaPublicada}</Text> : null}
      {resultado.estado === 'pronto' ? resultado.dados.map((ficha) => (
        <FichaPublicada key={ficha.id} api={api} ficha={ficha} fichas={resultado.dados}
          editar={() => editar(ficha)} recarregar={recarregar} />
      )) : null}
    </>
  );
}

function FichaPublicada({ api, ficha, fichas, editar, recarregar }: {
  api: Api; ficha: PrescricaoRecebida; fichas: PrescricaoRecebida[]; editar: () => void; recarregar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [estado, setEstado] = useState<'confirmar' | 'enviando' | 'erro'>();
  const retirar = async () => {
    setEstado('enviando');
    try {
      await api.retirar(ficha.id);
      recarregar();
    } catch {
      setEstado('erro');
    }
  };
  return (
    <ContentCard>
      <ResumoFicha ficha={ficha} />
      {ficha.arquivada && !ficha.retiradaEm ? <Text style={estilos.texto}>{texto.fichaArquivada}</Text> : null}
      {ficha.retiradaEm ? <Text style={estilos.texto}>{texto.fichaRetirada}</Text> : (
        estado ? (
          <>
            <Text style={estilos.texto}>{texto.confirmarRetirada}</Text>
            <PrimaryButton label={texto.retirarFicha} disabled={estado === 'enviando'} onPress={() => { void retirar(); }} />
            <SecondaryButton label={texto.cancelarEdicao} disabled={estado === 'enviando'} onPress={() => setEstado(undefined)} />
            {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroAlterarFicha}</Text> : null}
          </>
        ) : (
          <>
            <SecondaryButton label={texto.editarFicha} onPress={editar} />
            <SecondaryButton label={texto.retirarFicha} onPress={() => setEstado('confirmar')} />
          </>
        )
      )}
      {ficha.arquivada || ficha.retiradaEm ? <ProporPlanoSemanal vinculoId={ficha.vinculoId} fichas={fichas}
        substituiPrescricaoId={ficha.id} enviar={(dados) => api.enviarProposta(dados)} /> : null}
    </ContentCard>
  );
}
