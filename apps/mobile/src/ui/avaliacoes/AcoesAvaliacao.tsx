import type { PoseFotoAvaliacao } from '@academia/contracts';
import { Text, View } from 'react-native';

import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import { poses } from './avaliacaoFormulario';
import type { EstadoEdicao } from './controleAvaliacao';
import type { avaliacaoText } from './translations';

type Texto = (typeof avaliacaoText)[keyof typeof avaliacaoText];
interface Estilos { formulario: object; fotos: object; texto: object }

/** Contagem de fotos e envio de uma nova, só em rascunho já salvo. */
export function SecaoFotos({ text, styles, estado, ocupado, quantidade, onAnexar, pose, onPose }: {
  text: Texto; styles: Estilos; estado: EstadoEdicao; ocupado: boolean; quantidade: number; onAnexar: () => void;
  /** Pose marcada para a próxima foto; sem `onPose` a escolha não aparece. */
  pose?: PoseFotoAvaliacao; onPose?: (pose: PoseFotoAvaliacao | undefined) => void;
}) {
  const rotulo = estado === 'anexando' ? text.anexando : estado === 'erroFoto' ? text.repetirFoto : text.adicionarFoto;
  return (
    <View style={styles.fotos}>
      <Text style={styles.texto}>{text.fotosAnexadas}: {quantidade}</Text>
      {onPose ? <>
        <Text style={styles.texto}>{`${text.poseDaFoto}: ${pose ? text.pose[pose] : text.semPose}`}</Text>
        {poses.map((opcao) => (
          <SecondaryButton key={opcao} disabled={ocupado} label={pose === opcao ? `${text.pose[opcao]} · ${text.selecionado}` : text.pose[opcao]}
            onPress={() => onPose(pose === opcao ? undefined : opcao)} />
        ))}
      </> : null}
      <SecondaryButton label={rotulo} disabled={ocupado} onPress={onAnexar} />
    </View>
  );
}

/** O rascunho mudou em outro aparelho: a versão de lá está no formulário e a pessoa escolhe qual fica. */
export function EscolhaDoRascunho({ text, styles, onReaplicar, onManterServidor }: {
  text: Texto; styles: Estilos; onReaplicar: () => void; onManterServidor: () => void;
}) {
  return (
    <View style={styles.formulario}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.rascunhoMudou}</Text>
      <Text style={styles.texto}>{text.avisoReaplicar}</Text>
      <PrimaryButton label={text.reaplicar} onPress={onReaplicar} />
      <SecondaryButton label={text.manterServidor} onPress={onManterServidor} />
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
