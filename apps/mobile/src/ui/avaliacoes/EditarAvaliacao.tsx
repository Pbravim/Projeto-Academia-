import type { Avaliacao } from '@academia/contracts';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { generateId } from '../../shared/utils/generateId';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { type CamposAvaliacao as Campos, iniciarFormulario, montarDados } from './avaliacaoFormulario';
import { CamposAvaliacao } from './CamposAvaliacao';
import { avaliacaoText } from './translations';

type Estado = 'pronto' | 'salvando' | 'salvo' | 'erroSalvar' | 'publicando' | 'erroPublicar';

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
  const [campos, setCampos] = useState(() => iniciarFormulario(avaliacao));
  const [persistido, setPersistido] = useState(Boolean(avaliacao));
  const [validar, setValidar] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [estado, setEstado] = useState<Estado>('pronto');
  const emCurso = useRef(false);
  const ocupado = estado === 'salvando' || estado === 'publicando';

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
      onSalvar(await api.salvar(vinculoId, id, dados));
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
      setEstado('erroPublicar');
    } finally {
      emCurso.current = false;
    }
  }

  const erro = estado === 'erroSalvar' || estado === 'erroPublicar';
  return (
    <View style={styles.formulario}>
      <Text accessibilityRole="header" style={styles.titulo}>{avaliacao ? text.rascunho : text.nova}</Text>
      <Text style={styles.texto}>{text.privacidade}</Text>
      <CamposAvaliacao {...{ campos, trocar, validar }} bloqueado={ocupado || confirmar} />
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text[estado]}</Text> : null}
      {estado === 'salvo' ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.salvo}</Text> : null}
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
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 15 },
  });
}
