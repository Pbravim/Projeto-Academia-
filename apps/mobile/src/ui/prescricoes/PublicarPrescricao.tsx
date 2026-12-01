import type { ExercicioDePrescricao, PrescricaoRecebida, VinculoPublicavel } from '@academia/contracts';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import {
  CampoPrescricao, CarregandoPrescricao, FalhaPrescricao, PrescricaoModal, ResumoFicha, usePrescricaoUi,
} from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

type Api = Pick<PrescricoesApi, 'vinculosPublicaveis' | 'doVinculo' | 'catalogo' | 'publicar' | 'atualizar' | 'retirar'>;

export function PublicarPrescricao({ api }: { api: Api }) {
  const { texto } = usePrescricaoUi();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <SecondaryButton label={texto.publicar} onPress={() => setAberto(true)} />
      {aberto ? (
        <PrescricaoModal titulo={texto.publicar} onClose={() => setAberto(false)}>
          <EscolherVinculo api={api} />
        </PrescricaoModal>
      ) : null}
    </>
  );
}

function EscolherVinculo({ api }: { api: Api }) {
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
        <FormularioPrescricao api={api} vinculo={vinculo} />
      </>
    );
  }
  if (resultado.dados.length === 0) return <Text style={estilos.texto}>{texto.nenhumAluno}</Text>;
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.escolherAluno}</Text>
      {resultado.dados.map((item) => (
        <SecondaryButton key={item.id} label={item.aluno.nome === item.emailAluno
          ? item.aluno.nome
          : `${item.aluno.nome} · ${item.emailAluno}`} onPress={() => setVinculo(item)} />
      ))}
    </>
  );
}

function FormularioPrescricao({ api, vinculo }: { api: Api; vinculo: VinculoPublicavel }) {
  const { texto, estilos } = usePrescricaoUi();
  const [edicao, setEdicao] = useState<PrescricaoRecebida>();
  const [revision, setRevision] = useState(0);
  const [atualizada, setAtualizada] = useState(false);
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
      <EditorPrescricao key={edicao?.id ?? 'nova'} api={api} vinculo={vinculo} edicao={edicao} aoPublicar={aoPublicar} />
      {!edicao && atualizada ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.novaVersaoPublicada}</Text> : null}
      {!edicao ? <FichasPublicadas key={revision} api={api} vinculoId={vinculo.id} editar={(ficha) => {
        setAtualizada(false);
        setEdicao(ficha);
      }} /> : null}
    </>
  );
}

function EditorPrescricao({ api, vinculo, edicao, aoPublicar }: {
  api: Api; vinculo: VinculoPublicavel; edicao?: PrescricaoRecebida; aoPublicar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [nome, setNome] = useState(edicao?.nome ?? '');
  const [selecionados, setSelecionados] = useState<ExercicioDePrescricao[]>(edicao?.exercicios ?? []);
  const [estado, setEstado] = useState<'enviando' | 'erro' | 'publicada'>();
  const tentativa = useRef<ReturnType<typeof generateId> | undefined>(undefined);
  const emEnvio = useRef(false);
  const enviando = estado === 'enviando';

  const editar = () => {
    tentativa.current = undefined;
    setEstado(undefined);
  };

  const publicar = async () => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    setEstado('enviando');
    tentativa.current ??= generateId();
    try {
      const conteudo = { nome: nome.trim(), exercicioIds: selecionados.map(({ id }) => id) };
      if (edicao) await api.atualizar(edicao.id, { ...conteudo, versaoBase: edicao.versao });
      else await api.publicar({ ...conteudo, id: tentativa.current, vinculoId: vinculo.id });
      setNome('');
      setSelecionados([]);
      tentativa.current = undefined;
      setEstado('publicada');
      aoPublicar();
    } catch {
      setEstado('erro');
    } finally {
      emEnvio.current = false;
    }
  };

  return (
    <>
      <Text style={estilos.titulo}>{texto.aluno} · {vinculo.aluno.nome}</Text>
      <CampoPrescricao label={texto.nomeFicha} value={nome} maxLength={120} editable={!enviando}
        onChangeText={(valor) => { editar(); setNome(valor); }} />
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.selecionados}</Text>
      {selecionados.map(({ id, nome: exercicio }) => (
        <SecondaryButton key={id} disabled={enviando} label={`${texto.remover} · ${exercicio}`}
          onPress={() => { editar(); setSelecionados((itens) => itens.filter((item) => item.id !== id)); }} />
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
      <PrimaryButton label={enviando ? texto.publicando : edicao ? texto.publicarVersao : texto.publicar}
        disabled={enviando || !nome.trim() || selecionados.length === 0}
        onPress={() => { void publicar(); }} />
      {estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erroPublicar}</Text> : null}
      {estado === 'publicada' ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.publicada}</Text> : null}
    </>
  );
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
        <SecondaryButton key={item.id} label={`${texto.adicionar} · ${item.nome}`}
          disabled={desabilitado || selecionados.some(({ id }) => id === item.id)} onPress={() => selecionar(item)} />
      ))}
    </View>
  );
}

function FichasPublicadas({ api, vinculoId, editar }: { api: Api; vinculoId: string; editar: (ficha: PrescricaoRecebida) => void }) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => api.doVinculo(vinculoId), [api, vinculoId]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.publicadas}</Text>
      {resultado.estado === 'carregando' ? <CarregandoPrescricao /> : null}
      {resultado.estado === 'erro' ? <FalhaPrescricao repetir={recarregar} /> : null}
      {resultado.estado === 'pronto' && !resultado.dados.length ? <Text style={estilos.texto}>{texto.nenhumaPublicada}</Text> : null}
      {resultado.estado === 'pronto' ? resultado.dados.map((ficha) => (
        <FichaPublicada key={ficha.id} api={api} ficha={ficha} editar={() => editar(ficha)} recarregar={recarregar} />
      )) : null}
    </>
  );
}

function FichaPublicada({ api, ficha, editar, recarregar }: { api: Api; ficha: PrescricaoRecebida; editar: () => void; recarregar: () => void }) {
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
    </ContentCard>
  );
}
