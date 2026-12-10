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

type Estado = 'pronto' | 'salvando' | 'salvo' | 'erroSalvar' | 'anexando' | 'erroFoto' | 'publicando' | 'erroPublicar';

export function EditarAvaliacao({ api, vinculoId, avaliacao, onSalvar, onPublicar, onVoltar }: {
  api: AvaliacoesClient;
  vinculoId: string;
  avaliacao?: Avaliacao;
  onSalvar: (atualizada: Avaliacao) => void;
  onPublicar: (atualizada: Avaliacao) => void;
  onVoltar: () => void;
}) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [id] = useState(() => avaliacao?.id ?? generateId());
  const [registroSalvo, setRegistroSalvo] = useState(avaliacao);
  const [campos, setCampos] = useState(() => iniciarFormulario(avaliacao));
  const [persistido, setPersistido] = useState(Boolean(avaliacao));
  const [fotos, setFotos] = useState(avaliacao?.fotos ?? []);
  const [validar, setValidar] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [estado, setEstado] = useState<Estado>('pronto');
  const emCurso = useRef(false);
  const ocupado = estado === 'salvando' || estado === 'anexando' || estado === 'publicando';

  function trocar<K extends keyof Campos>(campo: K, valor: Campos[K]) {
    if (emCurso.current) return;
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setPersistido(false);
    setEstado('pronto');
  }

  async function salvar() {
    if (emCurso.current) return;
    setValidar(true);
    const dados = montarDados(campos);
    if (!dados) return;
    emCurso.current = true;
    setEstado('salvando');
    try {
      const salva = await api.salvar(vinculoId, id, dados);
      onSalvar(salva);
      setRegistroSalvo(salva);
      setFotos(salva.fotos ?? []);
      setPersistido(true);
      setEstado('salvo');
      setValidar(false);
    } catch {
      setEstado('erroSalvar');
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

  const erro = estado === 'erroSalvar' || estado === 'erroFoto' || estado === 'erroPublicar';
  return (
    <View style={styles.formulario}>
      <Text accessibilityRole="header" style={styles.titulo}>{avaliacao ? text.rascunho : text.nova}</Text>
      <Text style={styles.texto}>{text.privacidade}</Text>
      <CamposAvaliacao {...{ campos, trocar, validar }} bloqueado={ocupado || confirmar} />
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
          <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.avisoPublicacao}</Text>
          <PrimaryButton label={ocupado ? text.publicando : text.confirma} disabled={ocupado} onPress={() => { void publicar(); }} />
          <SecondaryButton label={text.cancela} disabled={ocupado} onPress={() => { setConfirmar(false); setEstado('pronto'); }} />
        </View>
      ) : (
        <>
          <PrimaryButton label={ocupado ? text.salvando : text.salvar} disabled={ocupado} onPress={() => { void salvar(); }} />
          {persistido ? <SecondaryButton label={text.publicar} disabled={ocupado} onPress={() => setConfirmar(true)} /> : null}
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
