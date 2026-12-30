import { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  /** Rótulo do dia já traduzido; `null` fecha o modal. */
  dia: string | null;
  treinos: { id: string; name: string }[];
  treinoAtualId: string | null;
  onEscolher: (treinoId: string | null) => void;
  onFechar: () => void;
}

/** Escolhe o treino (ou descanso) de um dia da semana modelo de um bloco. */
export function TreinoDoDiaModal({ dia, treinos, treinoAtualId, onEscolher, onFechar }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  if (!dia) return null;

  const opcoes: { id: string | null; nome: string }[] = [
    { id: null, nome: t('treinos.plano.descanso') },
    ...treinos.map((tr) => ({ id: tr.id, nome: tr.name })),
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onFechar}>
      <Pressable style={styles.fundo} onPress={onFechar}>
        <Pressable style={styles.folha} onPress={() => undefined}>
          <Text style={styles.titulo}>{t('plano.editor.escolherTreino', { dia })}</Text>
          <ScrollView style={styles.lista}>
            {opcoes.map((op) => {
              const ativo = op.id === treinoAtualId;
              return (
                <Pressable
                  key={op.id ?? 'descanso'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: ativo }}
                  onPress={() => onEscolher(op.id)}
                  style={({ pressed }) => [styles.opcao, ativo ? styles.opcaoAtiva : null, pressed ? styles.pressed : null]}
                >
                  <Text style={[styles.opcaoTexto, ativo ? styles.opcaoTextoAtivo : null]}>{op.nome}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onFechar} style={styles.cancelar}>
            <Text style={styles.cancelarTexto}>{t('common.cancel')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    fundo: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: 24 },
    folha: { backgroundColor: c.card, borderRadius: 20, padding: 18, gap: 12, maxHeight: '80%', borderWidth: 1, borderColor: c.cardBorder },
    titulo: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    lista: { flexGrow: 0 },
    opcao: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, marginBottom: 6, backgroundColor: c.cardAlt, minHeight: 44, justifyContent: 'center' },
    opcaoAtiva: { backgroundColor: c.accent },
    opcaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '600' },
    opcaoTextoAtivo: { color: c.accentText, fontWeight: '800' },
    pressed: { opacity: 0.7 },
    cancelar: { alignSelf: 'flex-end', paddingVertical: 8, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
    cancelarTexto: { color: c.accentInk, fontSize: 14, fontWeight: '700' },
  });
}
