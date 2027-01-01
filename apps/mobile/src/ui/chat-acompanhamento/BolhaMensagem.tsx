import type { PapelNoVinculo } from '@academia/contracts';
import { memo } from 'react';
import { type AccessibilityActionEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { BotaoIcone } from '../shared/components/BotaoIcone';
import { useLocale } from '../shared/i18n';
import { formatTime } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { compartilharTexto } from './AcoesDaMensagem';
import { AnexoMensagem } from './AnexoMensagem';
import type { LinhaDaConversa } from './linhasDaConversa';
import { chatText } from './translations';
import type { ChatClient, Rascunho } from './useConversaAcompanhamento';

interface Props {
  api: ChatClient;
  id: string;
  papel: PapelNoVinculo;
  linha: LinhaDaConversa;
  /** Nome do dia, quando a linha abre um. */
  dia?: string;
  /** Própria e ainda dentro do prazo de remoção. */
  removivel: boolean;
  perderAcesso: () => void;
  abrirAcoes: (linha: LinhaDaConversa) => void;
  pedirRemocao: (linha: LinhaDaConversa) => void;
}

/** Uma mensagem da conversa: separador do dia, bolha e horário no fim do grupo. */
export const BolhaMensagem = memo(function BolhaMensagem({ api, id, papel, linha, dia, removivel, perderAcesso, abrirAcoes, pedirRemocao }: Props) {
  const locale = useLocale();
  const text = chatText[locale];
  const c = useTheme();
  const styles = makeStyles(c);
  const { mensagem, abreGrupo, fechaGrupo } = linha;
  const minha = mensagem.autor === papel;
  const hora = formatTime(mensagem.enviadaEm, locale);
  const conteudo = mensagem.removidaEm ? text.removida : mensagem.texto;
  const acoes = {
    onLongPress: () => abrirAcoes(linha),
    accessibilityActions: [
      ...(mensagem.anexo ? [] : [{ name: 'copiar', label: text.copiar }]),
      ...(removivel ? [{ name: 'remover', label: text.remover }] : []),
    ],
    onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => {
      if (nativeEvent.actionName === 'remover') pedirRemocao(linha);
      else compartilharTexto(mensagem);
    },
  };
  const bolha = [styles.bolha, minha ? styles.minha : styles.outra, fechaGrupo ? (minha ? styles.pontaMinha : styles.pontaOutra) : null];
  const horario = fechaGrupo ? <Text style={[styles.hora, minha ? styles.tintaMinha : null]}>{hora}</Text> : null;

  return (
    <View style={abreGrupo ? styles.novoGrupo : styles.mesmoGrupo}>
      {dia ? <Text accessibilityRole="header" style={styles.dia}>{dia}</Text> : null}
      <View style={[styles.linha, minha ? styles.linhaMinha : null]}>
        {removivel ? <BotaoIcone icone="trash-outline" rotulo={text.remover} cor={c.textSecondary} onPress={() => pedirRemocao(linha)} /> : null}
        {mensagem.anexo && !mensagem.removidaEm ? (
          <View style={bolha}>
            <AnexoMensagem api={api} id={id} papel={papel} mensagem={{ ...mensagem, anexo: mensagem.anexo }} aoPerderAcesso={perderAcesso}
              propria={minha} acoes={removivel ? acoes : undefined} />
            {horario}
          </View>
        ) : (
          <Pressable {...(mensagem.removidaEm ? null : { ...acoes, accessibilityHint: text.dicaAcoes })}
            accessibilityLabel={`${minha ? text.voce : text[mensagem.autor]}, ${hora}: ${conteudo}`} style={bolha}>
            <Text style={[styles.texto, minha ? styles.tintaMinha : null, mensagem.removidaEm ? styles.removida : null]}>{conteudo}</Text>
            {horario}
          </Pressable>
        )}
      </View>
    </View>
  );
});

/** A mensagem que ainda não tem confirmação do servidor: já aparece na conversa, com o andamento embaixo. */
export function BolhaPendente({ rascunho, reenviar, descartar }: {
  rascunho: Exclude<Rascunho, { estado: 'editando' }>;
  reenviar: () => void;
  descartar: () => void;
}) {
  const text = chatText[useLocale()];
  const styles = makeStyles(useTheme());
  return (
    <View style={[styles.novoGrupo, styles.pendente]}>
      <View style={[styles.bolha, styles.minha, styles.pontaMinha]}>
        <Text style={[styles.texto, styles.tintaMinha]}>{rascunho.dados.texto}</Text>
      </View>
      {rascunho.estado === 'enviando' ? (
        <Text accessibilityLiveRegion="polite" style={styles.andamento}>{text.enviando}</Text>
      ) : (
        <View style={styles.falha}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{text.erroEnvio}</Text>
          <View style={styles.escolhas}>
            <AcaoDeTexto rotulo={text.descartar} onPress={descartar} />
            <AcaoDeTexto destaque rotulo={text.reenviar} onPress={reenviar} />
          </View>
        </View>
      )}
    </View>
  );
}

function AcaoDeTexto({ rotulo, destaque, onPress }: { rotulo: string; destaque?: boolean; onPress: () => void }) {
  const styles = makeStyles(useTheme());
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.acao, pressed ? styles.pressionado : null]}>
      <Text style={destaque ? styles.acaoDestaque : styles.acaoTexto}>{rotulo}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    novoGrupo: { marginTop: 12 },
    mesmoGrupo: { marginTop: 4 },
    dia: {
      alignSelf: 'center', overflow: 'hidden', marginTop: 4, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12,
      backgroundColor: c.cardAlt, color: c.textSecondary, fontSize: 12, fontWeight: '700',
    },
    linha: { flexDirection: 'row', alignItems: 'center' },
    linhaMinha: { justifyContent: 'flex-end' },
    // Borda também na própria, da cor dela: as duas ficam com a mesma medida.
    bolha: { maxWidth: '82%', flexShrink: 1, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
    minha: { backgroundColor: c.bolhaPropria, borderColor: c.bolhaPropria },
    outra: { backgroundColor: c.card, borderColor: c.cardBorder },
    pontaMinha: { borderBottomRightRadius: 4 },
    pontaOutra: { borderBottomLeftRadius: 4 },
    texto: { color: c.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '500' },
    removida: { fontStyle: 'italic' },
    hora: { alignSelf: 'flex-end', color: c.textSecondary, fontSize: 12 },
    tintaMinha: { color: c.bolhaPropriaTexto },
    pendente: { alignItems: 'flex-end', gap: 4 },
    andamento: { color: c.textSecondary, fontSize: 12 },
    falha: { maxWidth: '100%', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
    escolhas: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 20 },
    acao: { minHeight: 48, justifyContent: 'center' },
    acaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    acaoDestaque: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
    pressionado: { opacity: c.pressedOpacity },
  });
}
