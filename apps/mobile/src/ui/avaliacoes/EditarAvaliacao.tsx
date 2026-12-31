import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { generateId } from '../../shared/utils/generateId';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { AcoesAvaliacao, EscolhaDoRascunho, SecaoFotos } from './AcoesAvaliacao';
import { type CamposAvaliacao as Campos, iniciarFormulario, montarDados } from './avaliacaoFormulario';
import { CamposAvaliacao } from './CamposAvaliacao';
import { type EstadoEdicao, recusadaPeloVinculo } from './controleAvaliacao';
import { avaliacaoText } from './translations';
import { useCorrecaoAvaliacao } from './useCorrecaoAvaliacao';
import { useFotosAvaliacao } from './useFotosAvaliacao';
import { useRascunhoAvaliacao } from './useRascunhoAvaliacao';

const ESTADOS_OCUPADOS = new Set<EstadoEdicao>(['salvando', 'anexando', 'publicando']);
const ESTADOS_ERRO = ['erroSalvar', 'erroCorrigir', 'erroConflitoCorrigir', 'erroRecarregarConflito', 'erroRecarregarRascunho',
  'erroRascunhoResalvo', 'erroFoto', 'erroPublicar'] as const;

function ehErro(estado: EstadoEdicao): estado is (typeof ESTADOS_ERRO)[number] {
  return (ESTADOS_ERRO as readonly EstadoEdicao[]).includes(estado);
}

function tituloDe(text: (typeof avaliacaoText)[keyof typeof avaliacaoText], modoCorrecao: boolean, avaliacao?: Avaliacao) {
  if (modoCorrecao) return text.corrigir;
  return avaliacao ? text.rascunho : text.nova;
}

export function EditarAvaliacao({ api, vinculoId, avaliacao, anterior, modoCorrecao = false, onSalvar, onPublicar, onVoltar, onEscolhaPendente }: {
  api: AvaliacoesClient;
  vinculoId: string;
  avaliacao?: Avaliacao;
  /** Avaliação mais recente do aluno: numa avaliação nova, sexo e nascimento já vêm dela. */
  anterior?: Avaliacao;
  modoCorrecao?: boolean;
  onSalvar: (atualizada: Avaliacao) => void;
  onPublicar: (atualizada: Avaliacao) => void;
  /** `salvamentoFalhou`: o servidor pode ter ficado com algo que a lista não tem. */
  onVoltar: (salvamentoFalhou?: boolean) => void;
  /** Há uma escolha entre o digitado e a versão do servidor: fechar a tela agora perderia o digitado. */
  onEscolhaPendente?: (pendente: boolean) => void;
}) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [id] = useState(() => avaliacao?.id ?? generateId());
  const [campos, setCampos] = useState(() => iniciarFormulario(avaliacao, anterior));
  const [pose, setPose] = useState<PoseFotoAvaliacao>();
  const [persistido, setPersistido] = useState(Boolean(avaliacao));
  const [validar, setValidar] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [estado, setEstado] = useState<EstadoEdicao>('pronto');
  /** O que estava digitado quando a versão do servidor tomou o lugar; com isto, falta escolher qual fica. */
  const [digitado, setDigitado] = useState<Campos | null>(null);
  const emCurso = useRef(false);
  const salvamentoFalhou = useRef(false);
  const escolhendo = digitado !== null;
  useEffect(() => {
    onEscolhaPendente?.(escolhendo);
    return () => onEscolhaPendente?.(false);
  }, [escolhendo, onEscolhaPendente]);
  const ocupado = ESTADOS_OCUPADOS.has(estado);
  const controle = { api, vinculoId, id, emCurso, setEstado, onPublicar };
  const fotos = useFotosAvaliacao(controle, { avaliacao, persistido, onSalvar });
  const rascunho = useRascunhoAvaliacao(controle, avaliacao);
  const correcao = useCorrecaoAvaliacao(controle, {
    avaliacao,
    aoConflito: (atualizada) => {
      if (atualizada) {
        setCampos(iniciarFormulario(atualizada));
        fotos.sincronizar(atualizada);
      }
      setConfirmar(false);
    },
  });

  function trocar<K extends keyof Campos>(campo: K, valor: Campos[K]) {
    if (emCurso.current) return;
    if (modoCorrecao) correcao.renovarTentativa();
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setPersistido(false);
    setEstado('pronto');
  }

  function mostrarServidor(servidor: Avaliacao, texto: Campos) {
    setDigitado(texto);
    setCampos(iniciarFormulario(servidor));
    fotos.sincronizar(servidor);
    onSalvar(servidor);
    setPersistido(true);
    setValidar(false);
    setConfirmar(false);
    setEstado('pronto');
  }

  function reaplicar() {
    if (!digitado) return;
    setCampos({ ...digitado, tinhaComposicao: digitado.tinhaComposicao || campos.tinhaComposicao });
    setDigitado(null);
    setPersistido(false);
  }

  async function salvar() {
    if (emCurso.current) return;
    setValidar(true);
    const dados = montarDados(campos);
    if (!dados) return;
    if (modoCorrecao && !confirmar) { setConfirmar(true); return; }
    emCurso.current = true;
    setEstado('salvando');
    // O servidor pode gravar a composição mesmo que a resposta se perca: daqui em diante,
    // esvaziar os campos tem de apagar o que foi enviado, e não "não mexer".
    if (dados.composicao) setCampos((atual) => (atual.tinhaComposicao ? atual : { ...atual, tinhaComposicao: true }));
    try {
      if (modoCorrecao && avaliacao) {
        await correcao.corrigir(dados);
        return;
      }
      const gravacao = await rascunho.gravar(dados);
      salvamentoFalhou.current = 'semRecarga' in gravacao;
      if ('semRecarga' in gravacao) { setEstado('erroRecarregarRascunho'); return; }
      if ('servidor' in gravacao) {
        mostrarServidor(gravacao.servidor, { ...campos, tinhaComposicao: campos.tinhaComposicao || Boolean(dados.composicao) });
        return;
      }
      const { salva } = gravacao;
      onSalvar(salva);
      fotos.sincronizar(salva);
      setPersistido(true);
      setEstado('salvo');
      setValidar(false);
    } catch (erro) {
      salvamentoFalhou.current = !modoCorrecao;
      if (recusadaPeloVinculo(controle, erro)) return;
      if (modoCorrecao) await correcao.falhou(erro);
      else setEstado('erroSalvar');
    } finally {
      emCurso.current = false;
    }
  }

  async function publicar() {
    if (emCurso.current) return;
    emCurso.current = true;
    setEstado('publicando');
    try {
      const resultado = await rascunho.publicar();
      if ('publicada' in resultado) onPublicar(resultado.publicada);
      else if ('servidor' in resultado) mostrarServidor(resultado.servidor, campos);
      else {
        setConfirmar(false);
        setEstado('resalvo' in resultado ? 'erroRascunhoResalvo' : 'erroRecarregarRascunho');
      }
    } catch (erro) {
      if (!recusadaPeloVinculo(controle, erro)) setEstado('erroPublicar');
    } finally {
      emCurso.current = false;
    }
  }

  return (
    <View style={styles.formulario}>
      <Text accessibilityRole="header" style={styles.titulo}>{tituloDe(text, modoCorrecao, avaliacao)}</Text>
      {modoCorrecao ? <Text style={styles.texto}>{text.dataOriginal}{campos.data}</Text> : <Text style={styles.texto}>{text.privacidade}</Text>}
      <CamposAvaliacao {...{ campos, trocar, validar }} ocultarData={modoCorrecao} bloqueado={ocupado || confirmar || digitado !== null} />
      {ehErro(estado) ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text[estado]}</Text> : null}
      {estado === 'erroVinculoEmConsulta'
        ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.suspensaVinculo}</Text> : null}
      {estado === 'salvo' ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.salvo}</Text> : null}
      {persistido && !digitado && !avaliacao?.publicadaEm ? (
        <SecaoFotos {...{ text, styles, estado, ocupado, pose }} quantidade={fotos.fotos.length} onPose={setPose}
          onAnexar={() => { void fotos.anexarFoto(pose); }} />
      ) : null}
      {digitado ? <EscolhaDoRascunho {...{ text, styles }} onReaplicar={reaplicar} onManterServidor={() => setDigitado(null)} /> : (
        <AcoesAvaliacao {...{ text, styles, modoCorrecao, confirmar, ocupado, persistido }}
          onSalvar={() => { void salvar(); }} onPublicar={() => { void publicar(); }}
          onConfirmar={() => setConfirmar(true)} onCancelar={() => { setConfirmar(false); setEstado('pronto'); }} />
      )}
      {/* Sair com a escolha por fazer perderia o que foi digitado sem a pessoa decidir. */}
      <SecondaryButton label={text.voltar} disabled={ocupado || escolhendo}
        onPress={() => onVoltar(salvamentoFalhou.current)} />
    </View>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    formulario: { gap: 12 },
    fotos: { gap: 8 },
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 15 },
  });
}
