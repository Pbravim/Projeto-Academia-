import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ExcluirTreinoOpcoes } from '../../../application/treinos/use-cases/DeleteTreinoUseCase';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  /** Treino a excluir; `null` = pergunta fechada. */
  treinoId: string | null;
  temSessaoEmAndamento?: (treinoId: string) => Promise<boolean>;
  onConfirm: (treinoId: string, opcoes?: ExcluirTreinoOpcoes) => void;
  onCancel: () => void;
}

/** Pergunta antes de excluir o treino. O histórico fica, a menos que a pessoa marque a caixa. */
export function ConfirmarExclusaoTreino({ treinoId, temSessaoEmAndamento, onConfirm, onCancel }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [apagarHistorico, setApagarHistorico] = useState(false);
  const [conferido, setConferido] = useState<{ treinoId: string; emAndamento: 'sim' | 'nao' | 'talvez' } | null>(null);

  useEffect(() => {
    setApagarHistorico(false);
    setConferido(null);
    if (!treinoId || !temSessaoEmAndamento) return undefined;
    let vale = true;
    void temSessaoEmAndamento(treinoId)
      .then((tem) => (tem ? 'sim' as const : 'nao' as const), () => 'talvez' as const)
      .then((emAndamento) => { if (vale) setConferido({ treinoId, emAndamento }); });
    return () => { vale = false; };
  }, [treinoId, temSessaoEmAndamento]);

  // Só pergunta depois de saber: o aviso não pode chegar com o dedo já no Excluir.
  const pronto = !temSessaoEmAndamento || conferido?.treinoId === treinoId;
  const emAndamento = conferido?.emAndamento;

  return (
    <ConfirmDialog
      visible={treinoId !== null && pronto}
      title={t('treinos.list.confirmDeleteTitle')}
      message={t(apagarHistorico ? 'treinos.list.confirmDeleteMessageComHistorico' : 'treinos.list.confirmDeleteMessage')}
      confirmLabel={t('common.delete')}
      destructive
      onConfirm={() => {
        if (!treinoId) return;
        if (apagarHistorico) onConfirm(treinoId, { apagarHistorico });
        else onConfirm(treinoId);
      }}
      onCancel={onCancel}
    >
      {emAndamento === 'sim' || emAndamento === 'talvez' ? (
        <Text style={styles.aviso}>
          {t(emAndamento === 'sim' ? 'treinos.list.confirmDeleteEmAndamento' : 'treinos.list.confirmDeleteTalvezEmAndamento')}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: apagarHistorico }}
        accessibilityLabel={t('treinos.list.apagarHistorico')}
        onPress={() => setApagarHistorico((marcada) => !marcada)}
        style={({ pressed }) => [styles.opcao, pressed ? { opacity: c.pressedOpacity } : null]}
      >
        <View style={[styles.caixa, apagarHistorico ? styles.caixaMarcada : null]}>
          {apagarHistorico ? <Text style={styles.marca}>✓</Text> : null}
        </View>
        <Text style={styles.rotulo}>{t('treinos.list.apagarHistorico')}</Text>
      </Pressable>
    </ConfirmDialog>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    aviso: {
      color: c.textPrimary, fontSize: 14, lineHeight: 21, padding: 12, borderRadius: 12,
      borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningBg,
    },
    opcao: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
    caixa: {
      width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.inputBorder,
      alignItems: 'center', justifyContent: 'center', backgroundColor: c.inputBg,
    },
    caixaMarcada: { borderColor: c.error, backgroundColor: c.error },
    marca: { color: c.errorText, fontSize: 14, lineHeight: 18, fontWeight: '800' },
    rotulo: { flex: 1, color: c.textPrimary, fontSize: 14, lineHeight: 20 },
  });
}
