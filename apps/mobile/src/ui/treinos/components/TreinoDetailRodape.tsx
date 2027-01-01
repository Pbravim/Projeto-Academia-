import { useContext, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AvisoPerguntaPendente, PerguntaPendenteContext } from '../../sessao/perguntaPendente';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  salvando: boolean;
  /** A última tentativa de salvar falhou. */
  naoSalvou: boolean;
  onSalvar: () => void;
  /** Salva o que foi digitado e inicia a sessão. Ausente = a barra só salva. */
  onComecar?: () => Promise<void>;
  getSessaoAtiva: () => Promise<{ treinoNomeSnapshot: string } | null>;
  onGoToSessao: () => void;
}

/** Ações do treino aberto, fixas no fim da tela: antes ficavam no meio da rolagem, depois do último exercício. */
export function TreinoDetailRodape({ salvando, naoSalvou, onSalvar, onComecar, getSessaoAtiva, onGoToSessao }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [comecando, setComecando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [emAndamento, setEmAndamento] = useState<string | null>(null);
  const temPerguntaPendente = useContext(PerguntaPendenteContext);
  const [avisarPergunta, setAvisarPergunta] = useState(false);
  const ocupado = salvando || comecando;
  // Trava na hora: o estado só muda no próximo desenho, e dois toques rápidos criariam duas sessões.
  const emCurso = useRef(false);

  const comecar = async (semPerguntar = false) => {
    if (!onComecar || ocupado || emCurso.current) return;
    emCurso.current = true;
    setComecando(true);
    setFalhou(false);
    try {
      const sessao = await getSessaoAtiva();
      if (sessao) setEmAndamento(sessao.treinoNomeSnapshot);
      else if (!semPerguntar && temPerguntaPendente()) setAvisarPergunta(true);
      else await onComecar();
    } catch {
      setFalhou(true);
    } finally {
      emCurso.current = false;
      setComecando(false);
    }
  };

  const erro = naoSalvou ? 'treinos.detail.naoSalvou' : falhou ? 'sessao.errors.iniciar' : null;

  return (
    <View style={styles.barra}>
      {erro ? <Text accessibilityLiveRegion="polite" style={styles.erro}>{t(erro)}</Text> : null}
      <View style={styles.acoes}>
        <Pressable accessibilityRole="button" onPress={onSalvar} disabled={ocupado}
          style={({ pressed }) => [
            styles.botao, onComecar ? styles.secundario : styles.primario, pressed ? styles.pressionado : null, ocupado ? styles.inativo : null,
          ]}>
          <Text style={[styles.texto, onComecar ? styles.textoSecundario : null]}>
            {salvando ? t('treinos.detail.salvando') : t('treinos.detail.salvarTreino')}
          </Text>
        </Pressable>
        {onComecar ? (
          <Pressable accessibilityRole="button" onPress={() => comecar()} disabled={ocupado}
            style={({ pressed }) => [styles.botao, styles.primario, pressed ? styles.pressionado : null, ocupado ? styles.inativo : null]}>
            <Text style={styles.texto}>{t('treinos.detail.comecarTreino')}</Text>
          </Pressable>
        ) : null}
      </View>
      {emAndamento !== null ? (
        <ConfirmDialog
          visible
          title={t('treinos.detail.jaEmAndamento.title')}
          message={t('treinos.detail.jaEmAndamento.message', { nome: emAndamento })}
          confirmLabel={t('treinos.detail.jaEmAndamento.confirmLabel')}
          onConfirm={() => { setEmAndamento(null); onGoToSessao(); }}
          onCancel={() => setEmAndamento(null)}
        />
      ) : null}
      {avisarPergunta ? (
        <AvisoPerguntaPendente
          onResponder={() => { setAvisarPergunta(false); onGoToSessao(); }}
          onComecar={() => { setAvisarPergunta(false); void comecar(true); }}
        />
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    barra: { paddingHorizontal: 20, paddingVertical: 10, gap: 8, backgroundColor: c.background, borderTopWidth: 1, borderTopColor: c.cardBorder },
    acoes: { flexDirection: 'row', gap: 10 },
    botao: { flex: 1, minHeight: 50, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    primario: { backgroundColor: c.accent },
    secundario: { backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    pressionado: { opacity: c.pressedOpacity },
    inativo: { opacity: 0.6 },
    texto: { color: c.accentText, fontSize: 15, fontWeight: '800', textAlign: 'center' },
    textoSecundario: { color: c.textPrimary },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
  });
}
