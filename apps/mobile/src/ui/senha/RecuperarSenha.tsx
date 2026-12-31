import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { codigoDeSenhaCompleto, senhaNovaAceita } from '../../domain/conta/senha';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import type { AcoesDeSenha } from './acoesDeSenha';
import { Campo, SituacaoDoEnvio } from './Campo';
import { senhaText } from './translations';
import { useEnvioDeSenha } from './useEnvioDeSenha';

/** A API ignora, sem avisar, um novo pedido antes disso: a tela não o oferece. */
const ESPERA_REENVIO_MS = 60_000;

function useEsperaDoReenvio() {
  const [envio, setEnvio] = useState(0);
  const [liberado, setLiberado] = useState(0);
  useEffect(() => {
    if (!envio) return undefined;
    const timer = setTimeout(() => setLiberado(envio), ESPERA_REENVIO_MS);
    return () => clearTimeout(timer);
  }, [envio]);
  return { esperando: envio !== liberado, enviado: () => setEnvio((anterior) => anterior + 1) };
}

interface Props {
  emailInicial: string;
  acoes: Pick<AcoesDeSenha, 'pedirCodigo' | 'redefinir'>;
  onRedefinida: (email: string) => void;
  onVoltar: () => void;
}

/** Esqueci minha senha: pede o e-mail, depois o código recebido e a senha nova. */
export function RecuperarSenha({ emailInicial, acoes, onRedefinida, onVoltar }: Props) {
  const text = senhaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [email, setEmail] = useState(emailInicial);
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [pedido, setPedido] = useState<string>();
  const { enviando, falha, enviar } = useEnvioDeSenha();
  const { esperando, enviado } = useEsperaDoReenvio();
  const endereco = email.trim();
  const podeSalvar = !enviando && codigoDeSenhaCompleto(codigo) && senhaNovaAceita(senha);

  const pedir = async (para: string) => {
    if (!para || !(await enviar(() => acoes.pedirCodigo(para)))) return;
    setPedido(para);
    enviado();
  };
  const salvar = async () => {
    if (!pedido || !podeSalvar) return;
    if (await enviar(() => acoes.redefinir(pedido, codigo.trim(), senha))) onRedefinida(pedido);
  };

  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.tituloRecuperar}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.mensagem}>{pedido ? text.codigoEnviado : text.instrucoes}</Text>
      {pedido ? (
        <>
          <Text style={styles.email}>{pedido}</Text>
          <Campo rotulo={text.codigo} value={codigo} onChangeText={setCodigo} autoComplete="one-time-code" editable={!enviando} />
          <Campo
            rotulo={text.senhaNova} apoio={text.regraSenha} value={senha} onChangeText={setSenha}
            autoComplete="new-password" secureTextEntry editable={!enviando} onSubmitEditing={() => { void salvar(); }}
          />
          <SituacaoDoEnvio {...{ enviando, falha }} />
          <PrimaryButton label={text.salvar} disabled={!podeSalvar} onPress={() => { void salvar(); }} />
          {esperando ? <Text style={styles.mensagem}>{text.esperaReenvio}</Text> : null}
          <SecondaryButton label={text.reenviar} disabled={enviando || esperando} onPress={() => { void pedir(pedido); }} />
        </>
      ) : (
        <>
          <Campo
            rotulo={text.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email"
            editable={!enviando} onSubmitEditing={() => { void pedir(endereco); }}
          />
          <SituacaoDoEnvio {...{ enviando, falha }} />
          <PrimaryButton label={text.enviarCodigo} disabled={enviando || !endereco} onPress={() => { void pedir(endereco); }} />
        </>
      )}
      <SecondaryButton label={text.voltar} disabled={enviando} onPress={onVoltar} />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    secao: { gap: 10 },
    titulo: { fontSize: 18, fontWeight: '700', color: c.textPrimary },
    email: { fontSize: 16, fontWeight: '700', color: c.textPrimary },
    mensagem: { fontSize: 14, color: c.textSecondary },
  });
}
