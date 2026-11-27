import type { PedidoCadastroProfissional, SolicitarCadastroProfissional } from '@academia/contracts';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import type { AnexoCip } from '../../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { SeletorCip } from './SeletorCip';

type Campo = keyof SolicitarCadastroProfissional;
const campos: Campo[] = ['nome', 'numeroRegistro', 'conselhoRegional'];
const dadosIniciais = { nome: '', numeroRegistro: '', conselhoRegional: '' };
const limites = {
  nome: { min: 2, max: 160 },
  numeroRegistro: { min: 1, max: 40 },
  conselhoRegional: { min: 2, max: 100 },
};

function erroDeValidacao(campo: Campo, valor: string): string | null {
  if (Array.from(valor.trim()).length < limites[campo].min) return 'campoInvalido';
  if (campo === 'numeroRegistro' && !/[0-9]/.test(valor)) return 'registroInvalido';
  return null;
}

interface Props {
  pedido?: PedidoCadastroProfissional;
  enviar: (dados: SolicitarCadastroProfissional, cip?: AnexoCip) => Promise<PedidoCadastroProfissional>;
  onEnviado: (pedido: PedidoCadastroProfissional) => void;
}

export function FormularioCadastroProfissional({ pedido, enviar, onEnviado }: Props) {
  const t = useT();
  const colors = useTheme();
  const styles = makeStyles(colors);
  const [dados, setDados] = useState(pedido ?? dadosIniciais);
  const [visitados, setVisitados] = useState<Partial<Record<Campo, boolean>>>({});
  const [tentouEnviar, setTentouEnviar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [cip, setCip] = useState<AnexoCip>();
  const [selecionando, setSelecionando] = useState(false);
  const revalidacao = Boolean(pedido?.acessoProfissional) || pedido?.estado === 'APROVADO';
  const exigeCip = revalidacao || pedido?.estado === 'CIP_SOLICITADA';
  const instrucoes = revalidacao ? 'instrucoesRevalidacao' : pedido ? 'instrucoesReapresentacao' : 'instrucoes';

  const submit = async () => {
    setTentouEnviar(true);
    if (campos.some((campo) => erroDeValidacao(campo, dados[campo])) || (exigeCip && !cip)) return;
    setFalhou(false);
    setEnviando(true);
    try {
      onEnviado(await enviar({
        nome: dados.nome.trim(),
        numeroRegistro: dados.numeroRegistro.trim(),
        conselhoRegional: dados.conselhoRegional.trim(),
      }, cip));
    } catch {
      setFalhou(true);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <Text style={styles.texto}>{t(`cadastroProfissional.${instrucoes}`)}</Text>
      {campos.map((campo) => {
        const label = t(`cadastroProfissional.${campo}`);
        const erro = tentouEnviar || visitados[campo] ? erroDeValidacao(campo, dados[campo]) : null;
        const mensagem = erro ? t(`cadastroProfissional.${erro}`) : undefined;
        return (
          <View key={campo} style={styles.campo}>
            <Text style={styles.rotulo}>{label}</Text>
            <TextInput
              accessibilityHint={mensagem}
              accessibilityLabel={label}
              autoCapitalize={campo === 'nome' ? 'words' : 'characters'}
              autoCorrect={false}
              editable={!enviando}
              maxLength={limites[campo].max}
              onBlur={() => setVisitados((valor) => ({ ...valor, [campo]: true }))}
              onChangeText={(value) => setDados((valor) => ({ ...valor, [campo]: value }))}
              placeholder={campo === 'conselhoRegional' ? t('cadastroProfissional.conselhoExemplo') : undefined}
              placeholderTextColor={colors.inputPlaceholder}
              style={[styles.input, erro ? styles.inputInvalido : null]}
              value={dados[campo]}
            />
            {mensagem ? (
              <Text accessibilityLiveRegion="polite" style={styles.erro}>
                {mensagem}
              </Text>
            ) : null}
          </View>
        );
      })}
      {pedido ? (
        <SeletorCip
          arquivo={cip}
          obrigatorio={exigeCip}
          mostrarObrigatorio={tentouEnviar && !cip}
          enviando={enviando}
          onArquivo={setCip}
          onSelecionando={setSelecionando}
        />
      ) : null}
      {falhou ? <Text accessibilityRole="alert" style={styles.erro}>{t('cadastroProfissional.erroEnvio')}</Text> : null}
      <PrimaryButton
        disabled={enviando || selecionando}
        label={t(enviando ? 'cadastroProfissional.enviando' : pedido ? 'cadastroProfissional.reapresentar' : 'cadastroProfissional.enviar')}
        onPress={() => { void submit(); }}
      />
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    texto: { color: c.textSecondary, fontSize: 15 },
    campo: { gap: 6 },
    rotulo: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    input: {
      minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder,
      backgroundColor: c.inputBg, color: c.inputText, paddingHorizontal: 14, fontSize: 16,
    },
    inputInvalido: { borderColor: c.error },
    erro: { color: c.error, fontSize: 14 },
  });
}
