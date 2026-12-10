import type { Avaliacao } from '@academia/contracts';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { generateId } from '../../shared/utils/generateId';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { type CamposAvaliacao as Campos, iniciarFormulario, montarDados } from './avaliacaoFormulario';
import { CamposAvaliacao } from './CamposAvaliacao';
import { avaliacaoText } from './translations';

type Estado = 'pronto' | 'salvando' | 'salvo' | 'erroSalvar' | 'erroCorrigir' | 'erroConflitoCorrigir'
  | 'erroRecarregarConflito' | 'anexando' | 'erroFoto' | 'publicando' | 'erroPublicar';

export function EditarAvaliacao({ api, vinculoId, avaliacao, modoCorrecao = false, onSalvar, onPublicar, onVoltar }: {
  api: AvaliacoesClient;
  vinculoId: string;
  avaliacao?: Avaliacao;
  modoCorrecao?: boolean;
  onSalvar: (atualizada: Avaliacao) => void;
  onPublicar: (atualizada: Avaliacao) => void;
  onVoltar: () => void;
}) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [id] = useState(() => avaliacao?.id ?? generateId());
  const [registroSalvo, setRegistroSalvo] = useState(avaliacao);
  const [revisaoBase, setRevisaoBase] = useState(avaliacao?.revisao ?? 1);
  const [campos, setCampos] = useState(() => iniciarFormulario(avaliacao));
  const [persistido, setPersistido] = useState(Boolean(avaliacao));
  const [fotos, setFotos] = useState(avaliacao?.fotos ?? []);
  const [validar, setValidar] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [estado, setEstado] = useState<Estado>('pronto');
  const emCurso = useRef(false);
  const tentativaId = useRef(generateId());
  const ocupado = estado === 'salvando' || estado === 'anexando' || estado === 'publicando';

  function trocar<K extends keyof Campos>(campo: K, valor: Campos[K]) {
    if (emCurso.current) return;
    if (modoCorrecao) tentativaId.current = generateId();
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setPersistido(false);
    setEstado('pronto');
  }

  async function salvar() {
    if (emCurso.current) return;
    setValidar(true);
    const dados = montarDados(campos);
    if (!dados) return;
    if (modoCorrecao && !confirmar) { setConfirmar(true); return; }
    emCurso.current = true;
    setEstado('salvando');
    try {
      if (modoCorrecao && avaliacao) {
        const { data: _dataOriginal, ...camposEditaveis } = dados;
        const corrigida = await api.corrigir(vinculoId, avaliacao.id, {
          ...camposEditaveis, revisaoBase, tentativaId: tentativaId.current,
        });
        onPublicar(corrigida);
        return;
      }
      const salva = await api.salvar(vinculoId, id, dados);
      onSalvar(salva);
      setRegistroSalvo(salva);
      setFotos(salva.fotos ?? []);
      setPersistido(true);
      setEstado('salvo');
      setValidar(false);
    } catch (erro) {
      if (modoCorrecao) {
        if (erro instanceof AvaliacoesApiError && erro.status === 409) {
          try {
            const atualizada = (await api.listar(vinculoId, 'personal')).find((item) => item.id === id);
            if (atualizada) {
              setRevisaoBase(atualizada.revisao);
              setCampos(iniciarFormulario(atualizada));
              setRegistroSalvo(atualizada);
              setFotos(atualizada.fotos ?? []);
              tentativaId.current = generateId();
              setConfirmar(false);
              setEstado('erroConflitoCorrigir');
              return;
            }
          } catch { /* Abaixo mantemos os dados e evitamos tratar o conflito como sucesso. */ }
          setConfirmar(false);
          setEstado('erroRecarregarConflito');
          return;
        }
        setEstado('erroCorrigir');
      } else {
        setEstado('erroSalvar');
      }
    } finally {
      emCurso.current = false;
    }
  }

  async function publicar() {
    if (emCurso.current) return;
    emCurso.current = true;
    setEstado('publicando');
    try {
      onPublicar(await api.publicar(vinculoId, id));
    } catch {
      try {
        const atualizada = (await api.listar(vinculoId, 'personal')).find((item) => item.id === id);
        if (atualizada?.publicadaEm) {
          onPublicar(atualizada);
          return;
        }
      } catch { /* Mantém a ação de tentar novamente. */ }
      setEstado('erroPublicar');
    } finally {
      emCurso.current = false;
    }
  }

  async function anexarFoto() {
    if (emCurso.current || !persistido) return;
    try {
      const selecao = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 1,
      });
      const asset = selecao.canceled ? undefined : selecao.assets[0];
      if (!asset) return;
      emCurso.current = true;
      setEstado('anexando');
      const imagem = await ImageManipulator.manipulate(asset.uri).resize({ width: Math.min(2400, asset.width) }).renderAsync();
      const normalizada = await imagem.saveAsync({ compress: 0.9, format: SaveFormat.JPEG });
      const arquivo = new File(normalizada.uri);
      try {
        const recebida = await api.anexarFoto(vinculoId, id, {
          uri: arquivo.uri, name: 'foto-avaliacao.jpg', type: 'image/jpeg',
        });
        const atualizadas = fotos.some((foto) => foto.id === recebida.id) ? fotos : [
          ...fotos, { id: recebida.id, tipo: 'image/jpeg' as const, tamanho: arquivo.size ?? 0 },
        ];
        setFotos(atualizadas);
        if (registroSalvo) {
          const salvo = { ...registroSalvo, fotos: atualizadas };
          setRegistroSalvo(salvo);
          onSalvar(salvo);
        }
        setEstado('salvo');
      } finally {
        try { if (arquivo.exists) arquivo.delete(); } catch { /* Arquivos temporários são descartáveis. */ }
      }
    } catch (erro) {
      if (erro instanceof AvaliacoesApiError && erro.status === 409) {
        try {
          const atualizada = (await api.listar(vinculoId, 'personal')).find((item) => item.id === id);
          if (atualizada?.publicadaEm) {
            onPublicar(atualizada);
            return;
          }
        } catch { /* Mantém o reenvio disponível se a avaliação não puder ser recarregada. */ }
      }
      setEstado('erroFoto');
    } finally {
      emCurso.current = false;
    }
  }

  const erro = estado === 'erroSalvar' || estado === 'erroCorrigir' || estado === 'erroConflitoCorrigir'
    || estado === 'erroRecarregarConflito' || estado === 'erroFoto' || estado === 'erroPublicar';
  return (
    <View style={styles.formulario}>
      <Text accessibilityRole="header" style={styles.titulo}>{modoCorrecao ? text.corrigir : avaliacao ? text.rascunho : text.nova}</Text>
      {modoCorrecao ? <Text style={styles.texto}>{text.dataOriginal}{campos.data}</Text> : <Text style={styles.texto}>{text.privacidade}</Text>}
      <CamposAvaliacao {...{ campos, trocar, validar }} ocultarData={modoCorrecao} bloqueado={ocupado || confirmar} />
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text[estado]}</Text> : null}
      {estado === 'salvo' ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.salvo}</Text> : null}
      {persistido && !avaliacao?.publicadaEm ? (
        <View style={styles.fotos}>
          <Text style={styles.texto}>{text.fotosAnexadas}: {fotos.length}</Text>
          <SecondaryButton label={estado === 'anexando' ? text.anexando : estado === 'erroFoto' ? text.repetirFoto : text.adicionarFoto}
          disabled={ocupado} onPress={() => { void anexarFoto(); }} />
        </View>
      ) : null}
      {confirmar ? (
        <View style={styles.formulario}>
          <Text accessibilityLiveRegion="polite" style={styles.texto}>{modoCorrecao ? text.avisoCorrecao : text.avisoPublicacao}</Text>
          <PrimaryButton label={ocupado ? (modoCorrecao ? text.salvando : text.publicando)
            : modoCorrecao ? text.confirmaCorrecao : text.confirma}
            disabled={ocupado} onPress={() => { if (modoCorrecao) void salvar(); else void publicar(); }} />
          <SecondaryButton label={text.cancela} disabled={ocupado} onPress={() => { setConfirmar(false); setEstado('pronto'); }} />
        </View>
      ) : (
        <>
          {!modoCorrecao ? <PrimaryButton label={ocupado ? text.salvando : text.salvar} disabled={ocupado} onPress={() => { void salvar(); }} /> : null}
          {!modoCorrecao && persistido ? <SecondaryButton label={text.publicar} disabled={ocupado} onPress={() => setConfirmar(true)} /> : null}
          {modoCorrecao ? <PrimaryButton label={text.corrigir} disabled={ocupado} onPress={() => { void salvar(); }} /> : null}
        </>
      )}
      <SecondaryButton label={text.voltar} disabled={ocupado} onPress={onVoltar} />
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
