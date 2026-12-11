import { Text, View } from 'react-native';

import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import type { EstadoEdicao } from './controleAvaliacao';
import type { avaliacaoText } from './translations';

type Texto = (typeof avaliacaoText)[keyof typeof avaliacaoText];
interface Estilos { formulario: object; fotos: object; texto: object }

/** Contagem de fotos e envio de uma nova, só em rascunho já salvo. */
export function SecaoFotos({ text, styles, estado, ocupado, quantidade, onAnexar }: {
  text: Texto; styles: Estilos; estado: EstadoEdicao; ocupado: boolean; quantidade: number; onAnexar: () => void;
}) {
  const rotulo = estado === 'anexando' ? text.anexando : estado === 'erroFoto' ? text.repetirFoto : text.adicionarFoto;
  return (
    <View style={styles.fotos}>
      <Text style={styles.texto}>{text.fotosAnexadas}: {quantidade}</Text>
      <SecondaryButton label={rotulo} disabled={ocupado} onPress={onAnexar} />
    </View>
  );
}

/** Botões do formulário: salvar e publicar o rascunho, ou corrigir a avaliação publicada, com a confirmação. */
export function AcoesAvaliacao({ text, styles, modoCorrecao, confirmar, ocupado, persistido, onSalvar, onPublicar, onConfirmar, onCancelar }: {
  text: Texto; styles: Estilos; modoCorrecao: boolean; confirmar: boolean; ocupado: boolean; persistido: boolean;
  onSalvar: () => void; onPublicar: () => void; onConfirmar: () => void; onCancelar: () => void;
}) {
  if (confirmar) {
    const rotulo = ocupado ? (modoCorrecao ? text.salvando : text.publicando)
      : modoCorrecao ? text.confirmaCorrecao : text.confirma;
    return (
      <View style={styles.formulario}>
        <Text accessibilityLiveRegion="polite" style={styles.texto}>{modoCorrecao ? text.avisoCorrecao : text.avisoPublicacao}</Text>
        <PrimaryButton label={rotulo} disabled={ocupado} onPress={modoCorrecao ? onSalvar : onPublicar} />
        <SecondaryButton label={text.cancela} disabled={ocupado} onPress={onCancelar} />
      </View>
    );
  }
  if (modoCorrecao) return <PrimaryButton label={text.corrigir} disabled={ocupado} onPress={onSalvar} />;
  return (
    <>
      <PrimaryButton label={ocupado ? text.salvando : text.salvar} disabled={ocupado} onPress={onSalvar} />
      {persistido ? <SecondaryButton label={text.publicar} disabled={ocupado} onPress={onConfirmar} /> : null}
    </>
  );
}
