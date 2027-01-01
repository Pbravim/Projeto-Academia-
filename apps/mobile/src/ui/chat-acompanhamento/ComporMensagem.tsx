import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BotaoIcone } from '../shared/components/BotaoIcone';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { descricaoAnexo, tamanhoLegivel } from './AnexoMensagem';
import { chatText } from './translations';
import type { AnexoPendente, useAnexosConversa } from './useAnexosConversa';
import { comTexto, type EditarRascunho, type Rascunho, textoDoRascunho } from './useConversaAcompanhamento';

type Anexos = ReturnType<typeof useAnexosConversa>;

/** O que ocupa o lugar da barra de abas na conversa: anexar, escrever e enviar numa linha. */
export function ComporMensagem({ rascunho, editar, enviar, anexo, anexos }: {
  rascunho: Rascunho;
  editar: EditarRascunho;
  enviar: () => void;
  anexo: AnexoPendente | null;
  anexos: Anexos;
}) {
  const text = chatText[useLocale()];
  const c = useTheme();
  const styles = makeStyles(c);
  const texto = textoDoRascunho(rascunho);
  const podeEnviar = rascunho.estado === 'editando' && Boolean(texto.trim());
  const espera = rascunho.estado === 'editando' || !texto.trim() ? null : rascunho.estado === 'enviando' ? text.esperaEnvio : text.esperaEscolha;
  return (
    <View style={styles.barra}>
      {espera ? <Text accessibilityLiveRegion="polite" style={styles.espera}>{espera}</Text> : null}
      <AnexoEmEnvio anexo={anexo} anexos={anexos} />
      <View style={styles.linha}>
        {anexos.disponivel && !anexo ? <BotoesDeAnexo anexos={anexos} recolhidos={Boolean(texto)} /> : null}
        <TextInput
          accessibilityLabel={text.mensagem}
          placeholder={text.mensagem}
          placeholderTextColor={c.textSecondary}
          multiline
          maxLength={2000}
          value={texto}
          onChangeText={(novo) => editar(comTexto(novo))}
          style={styles.entrada}
        />
        <BotaoIcone icone="send" rotulo={text.enviar} disabled={!podeEnviar} onPress={enviar}
          cor={podeEnviar ? c.accentText : c.tabText} style={podeEnviar ? styles.enviar : undefined} />
      </View>
    </View>
  );
}

/** Foto e PDF ficam à vista com o campo vazio; durante a escrita, dão o espaço ao texto e voltam pelo "+". */
function BotoesDeAnexo({ anexos, recolhidos }: { anexos: Anexos; recolhidos: boolean }) {
  const text = chatText[useLocale()];
  const c = useTheme();
  const styles = makeStyles(c);
  const [abertos, setAbertos] = useState(false);
  if (recolhidos && !abertos) {
    return <BotaoIcone icone="add" rotulo={text.anexar} cor={c.tabBarText} expandido={false} onPress={() => setAbertos(true)} />;
  }
  const anexar = (tipo: 'foto' | 'pdf') => { setAbertos(false); void anexos.anexar(tipo); };
  return (
    <View style={styles.anexar}>
      <BotaoIcone icone="image-outline" rotulo={text.anexarFoto} cor={c.tabBarText} onPress={() => anexar('foto')} />
      <BotaoIcone icone="document-attach-outline" rotulo={text.anexarPdf} cor={c.tabBarText} onPress={() => anexar('pdf')} />
    </View>
  );
}

function AnexoEmEnvio({ anexo, anexos }: { anexo: AnexoPendente | null; anexos: Anexos }) {
  const locale = useLocale();
  const text = chatText[locale];
  const styles = makeStyles(useTheme());
  if (!anexos.disponivel) return null;
  const erros = { tipo: text.anexoTipo, tamanho: text.anexoTamanho, recusado: text.anexoRecusado, selecao: text.anexoSelecao };
  const porcento = anexo ? Math.round(anexo.progresso * 100) : 0;
  return (
    <>
      {anexo ? (
        <View style={styles.pendente}>
          <Text style={styles.resumo}>{descricaoAnexo(anexo.arquivo.tipo, locale)} · {tamanhoLegivel(anexo.arquivo.tamanho, locale)}</Text>
          {anexo.estado === 'enviando' ? (
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: porcento }}>
              <Text accessibilityLiveRegion="polite" style={styles.apoio}>{text.enviandoAnexo} · {porcento}%</Text>
              <View style={styles.trilha}><View style={[styles.progresso, { width: `${porcento}%` }]} /></View>
            </View>
          ) : (
            <>
              <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{text.erroEnvioAnexo}</Text>
              <View style={styles.acoes}>
                <View style={styles.acao}><SecondaryButton label={text.reenviarAnexo} onPress={() => { void anexos.reenviar(); }} /></View>
                <View style={styles.acao}><SecondaryButton label={text.descartarAnexo} onPress={anexos.descartar} /></View>
              </View>
            </>
          )}
        </View>
      ) : null}
      {anexos.erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{erros[anexos.erro]}</Text> : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    // Assentada na faixa `tabBar` da janela: os ícones usam as cores da barra de abas.
    barra: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 8, paddingBottom: 4 },
    espera: { color: c.tabBarText, fontSize: 14, lineHeight: 20 },
    linha: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    anexar: { flexDirection: 'row' },
    entrada: {
      flex: 1, minWidth: 0, minHeight: 48, maxHeight: 132, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16,
      // No claro, quem destaca o campo é o fundo branco sobre a faixa escura (o contorno fica em 2,9:1);
      // no escuro os dois fundos são próximos, e o contorno passa de 3:1.
      borderWidth: 1, borderColor: c.textSecondary, backgroundColor: c.card, color: c.inputText, fontSize: 16, textAlignVertical: 'top',
    },
    enviar: { backgroundColor: c.accent },
    pendente: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: c.cardAlt },
    resumo: { color: c.textPrimary, fontSize: 15, fontWeight: '600' },
    apoio: { color: c.textSecondary, fontSize: 14 },
    // Sobre `cardAlt` o vermelho do tema claro não chega a 4,5:1; o erro tem o próprio fundo.
    erro: { padding: 8, borderRadius: 8, overflow: 'hidden', backgroundColor: c.card, color: c.error, fontSize: 14, fontWeight: '600' },
    trilha: { height: 6, borderRadius: 3, backgroundColor: c.cardBorder, overflow: 'hidden', marginTop: 6 },
    progresso: { height: 6, backgroundColor: c.accent },
    acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    acao: { flexGrow: 1, flexBasis: 132, minWidth: 0 },
  });
}
