import type { CodigoTreino } from '@academia/contracts';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatarCodigo, linkDoCodigo } from '../../../domain/treinos/codigo/codigoTreino';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useLocale, useT } from '../../shared/i18n';
import { formatFullDate } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';

import { AvisoNaoSalvo } from './avisos';
import type { CodigosTreinoDaTela } from './tipos';
import { useCompartilharPorCodigo } from './useCompartilharPorCodigo';
import { useContaConectada } from './useContaConectada';

interface Props {
  treinoId: string;
  codigos: CodigosTreinoDaTela;
  /** Há algo digitado no treino que ainda não foi salvo. */
  temPendencias?: () => boolean;
}

/** Só aparece com conta conectada. Trocar de conta recria tudo: nada de uma conta fica para outra. */
export function CompartilharPorCodigo({ treinoId, codigos, temPendencias }: Props) {
  const contaId = useContaConectada(codigos);
  if (!contaId) return null;
  return <Entrada key={contaId} treinoId={treinoId} codigos={codigos} temPendencias={temPendencias} />;
}

function Entrada({ treinoId, codigos, temPendencias }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [aberto, setAberto] = useState(false);

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setAberto(true)} style={styles.entrada}>
        <Text style={styles.secundarioTexto}>{t('treinos.codigo.compartilhar')}</Text>
      </Pressable>
      {aberto ? (
        <Painel treinoId={treinoId} codigos={codigos} temPendencias={temPendencias} onFechar={() => setAberto(false)} />
      ) : null}
    </>
  );
}

function Painel({ treinoId, codigos, temPendencias, onFechar }: Props & { onFechar: () => void }) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { gerado, ativos, erro, problema, ocupado, gerar, cancelar, recarregar } =
    useCompartilharPorCodigo(treinoId, codigos.codigos);
  const [avisarPendencias, setAvisarPendencias] = useState(false);
  const pedirCodigo = () => {
    if (temPendencias?.()) setAvisarPendencias(true);
    else void gerar();
  };
  const mensagemDeErro = () => {
    if (!problema) return t(erro!);
    const onde = problema.posicao ? 'exercicio' : 'treino';
    return t(`treinos.codigo.erros.${problema.tipo}_${onde}`, { ...problema, campo: t(`treinos.codigo.campos.${problema.campo}`) });
  };
  const [aCancelar, setACancelar] = useState<CodigoTreino | null>(null);

  const validade = (item: CodigoTreino) =>
    t('treinos.codigo.valeAte', { data: formatFullDate(new Date(item.expiraEm), locale) });

  const enviar = (item: CodigoTreino) => {
    const message = t('treinos.codigo.mensagem', {
      nome: item.nome,
      codigo: formatarCodigo(item.codigo),
      link: linkDoCodigo(item.codigo),
      validade: validade(item),
    });
    // Fechar a folha de compartilhamento sem enviar não é falha.
    void Share.share({ message }).catch(() => undefined);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onFechar}>
      <SafeAreaView style={styles.tela}>
        <ScrollView contentContainerStyle={styles.conteudo}>
          <Pressable accessibilityRole="button" onPress={onFechar} style={styles.voltar}>
            <Text style={styles.secundarioTexto}>{t('common.backArrow')}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.titulo}>{t('treinos.codigo.compartilhar')}</Text>
          <Text style={styles.ajuda}>{t('treinos.codigo.copia')}</Text>

          {erro ? <Text accessibilityLiveRegion="polite" style={styles.erro}>{mensagemDeErro()}</Text> : null}
          {erro === 'treinos.codigo.erros.sem_conta' ? codigos.entrada?.(true) : null}

          {gerado ? (
            <View style={styles.cartao}>
              <Text selectable style={styles.codigo}>{formatarCodigo(gerado.codigo)}</Text>
              <Text style={styles.ajuda}>{validade(gerado)}</Text>
              <Text selectable style={styles.ajuda}>{linkDoCodigo(gerado.codigo)}</Text>
              <Pressable accessibilityRole="button" onPress={() => enviar(gerado)} style={styles.primario}>
                <Text style={styles.primarioTexto}>{t('treinos.codigo.enviar')}</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={pedirCodigo}
              disabled={ocupado}
              style={[styles.primario, ocupado ? styles.inativo : null]}
            >
              <Text style={styles.primarioTexto}>{t('treinos.codigo.gerar')}</Text>
            </Pressable>
          )}

          <Text accessibilityRole="header" style={styles.subtitulo}>{t('treinos.codigo.meusCodigos')}</Text>
          {ocupado ? <ActivityIndicator color={c.accent} /> : null}
          {ativos === null && !ocupado ? (
            <Pressable accessibilityRole="button" onPress={() => { void recarregar(); }} style={styles.secundario}>
              <Text style={styles.secundarioTexto}>{t('treinos.codigo.tentarDeNovo')}</Text>
            </Pressable>
          ) : null}
          {ativos?.length === 0 ? <Text style={styles.ajuda}>{t('treinos.codigo.semCodigos')}</Text> : null}
          {ativos?.map((item) => (
            <View key={item.codigo} style={styles.cartao}>
              <Text style={styles.nome}>{item.nome}</Text>
              <Text selectable style={styles.ajuda}>{formatarCodigo(item.codigo)}</Text>
              <Text style={styles.ajuda}>{validade(item)}</Text>
              <View style={styles.acoes}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('treinos.codigo.enviarDe', { nome: item.nome })}
                  onPress={() => enviar(item)}
                  style={styles.secundario}
                >
                  <Text style={styles.secundarioTexto}>{t('treinos.codigo.enviar')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('treinos.codigo.cancelarDe', { nome: item.nome })}
                  onPress={() => setACancelar(item)}
                  disabled={ocupado}
                  style={styles.secundario}
                >
                  <Text style={styles.erro}>{t('treinos.codigo.cancelar')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>

        <ConfirmDialog
          visible={aCancelar !== null}
          title={t('treinos.codigo.confirmarTitulo')}
          message={t('treinos.codigo.confirmarMensagem', { nome: aCancelar?.nome ?? '' })}
          confirmLabel={t('treinos.codigo.cancelar')}
          destructive
          onConfirm={() => {
            const item = aCancelar;
            setACancelar(null);
            if (item) void cancelar(item.codigo);
          }}
          onCancel={() => setACancelar(null)}
        />
        {avisarPendencias ? (
          <AvisoNaoSalvo
            mensagem="treinos.naoSalvo.gerar"
            onContinuar={() => { setAvisarPendencias(false); void gerar(); }}
            onVoltar={() => setAvisarPendencias(false)}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    entrada: {
      alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10,
      backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder,
    },
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { padding: 20, gap: 14 },
    voltar: { alignSelf: 'flex-start', paddingVertical: 4 },
    titulo: { color: c.textPrimary, fontSize: 22, fontWeight: '800' },
    subtitulo: { color: c.textPrimary, fontSize: 18, fontWeight: '800', marginTop: 8 },
    ajuda: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
    cartao: { gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    codigo: { color: c.textPrimary, fontSize: 32, fontWeight: '800', letterSpacing: 3, textAlign: 'center' },
    nome: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    primario: { minHeight: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    primarioTexto: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    secundario: {
      minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
      backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder,
    },
    secundarioTexto: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    inativo: { opacity: 0.6 },
  });
}
