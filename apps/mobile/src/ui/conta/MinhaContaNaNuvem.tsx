import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ContaNaNuvem } from '../../application/auth/contaNaNuvem';
import { Campo, SituacaoDoEnvio } from '../senha/Campo';
import { useEnvioDeSenha } from '../senha/useEnvioDeSenha';
import { DangerButton } from '../shared/components/DangerButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { contaText } from './translations';

interface Props extends Pick<ContaNaNuvem, 'baixarDados' | 'compartilharDados'> {
  /** Quando dá certo a sessão acaba, e quem mostra o resultado é o formulário de entrada. */
  excluir: (senhaAtual: string) => Promise<void>;
}

/** Direitos de quem tem conta: levar uma cópia dos dados do servidor e excluir a conta. */
export function MinhaContaNaNuvem({ excluir, baixarDados, compartilharDados }: Props) {
  const text = contaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [excluindo, setExcluindo] = useState(false);

  if (excluindo) return <ExcluirConta excluir={excluir} onCancelar={() => setExcluindo(false)} />;
  return (
    <View style={styles.secao}>
      <Exportar {...{ baixarDados, compartilharDados }} />
      <DangerButton label={text.excluir} onPress={() => setExcluindo(true)} />
    </View>
  );
}

function Exportar({ baixarDados, compartilharDados }: Pick<Props, 'baixarDados' | 'compartilharDados'>) {
  const text = contaText[useLocale()];
  const styles = makeStyles(useTheme());
  const { enviando, falha, enviar } = useEnvioDeSenha();
  const [semCompartilhar, setSemCompartilhar] = useState(false);

  const exportar = () => enviar(async () => {
    setSemCompartilhar(false);
    const conteudo = await baixarDados();
    // Falha daqui é do aparelho, não do servidor: a mensagem é outra.
    await compartilharDados(conteudo, text.tituloArquivo).catch(() => setSemCompartilhar(true));
  });
  const local = semCompartilhar ? text.falhas.compartilhar : falha === 'muitasTentativas' ? text.falhas.exportacaoRepetida : null;

  return (
    <View style={styles.grupo}>
      <SecondaryButton label={text.exportar} disabled={enviando} onPress={() => { void exportar(); }} />
      <Text style={styles.apoio}>{text.exportarApoio}</Text>
      {local ? <Text accessibilityRole="alert" style={styles.erro}>{local}</Text> : null}
      <SituacaoDoEnvio enviando={enviando} falha={local ? undefined : falha} />
    </View>
  );
}

function ExcluirConta({ excluir, onCancelar }: Pick<Props, 'excluir'> & { onCancelar: () => void }) {
  const text = contaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [senha, setSenha] = useState('');
  const { enviando, falha, enviar } = useEnvioDeSenha();
  // A resposta pode ter se perdido depois de a API apagar a conta.
  const semResposta = falha === 'semResposta';

  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.avisoTitulo}</Text>
      {text.avisos.map((aviso) => <Text key={aviso} style={styles.aviso}>{aviso}</Text>)}
      <Text style={styles.destaque}>{text.guardeCopia}</Text>
      <Campo rotulo={text.senha} value={senha} onChangeText={setSenha} autoComplete="current-password" secureTextEntry editable={!enviando} />
      {semResposta ? <Text accessibilityRole="alert" style={styles.erro}>{text.falhas.exclusaoSemResposta}</Text> : null}
      <SituacaoDoEnvio enviando={enviando} falha={semResposta ? undefined : falha} />
      <DangerButton label={text.confirmar} disabled={enviando || senha.length === 0} onPress={() => { void enviar(() => excluir(senha)); }} />
      <SecondaryButton label={text.cancelar} disabled={enviando} onPress={onCancelar} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    secao: { gap: 10 },
    grupo: { gap: 6 },
    titulo: { fontSize: 18, fontWeight: '700', color: c.textPrimary },
    aviso: { fontSize: 14, lineHeight: 20, color: c.textSecondary },
    destaque: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: c.textPrimary },
    apoio: { fontSize: 13, lineHeight: 18, color: c.textSecondary },
    erro: { fontSize: 14, color: c.error },
  });
}
