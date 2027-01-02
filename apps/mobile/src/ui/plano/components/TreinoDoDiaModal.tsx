import { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  /** Rótulo do dia já traduzido; `null` fecha o modal. */
  dia: string | null;
  /** Inclui os arquivados, que não são opção: servem para marcar o dia que ainda aponta para um. */
  treinos: { id: string; name: string; arquivado?: boolean }[];
  treinoAtualId: string | null;
  onEscolher: (treinoId: string | null) => void;
  onFechar: () => void;
}

/** Escolhe o treino (ou nenhum) de um dia da semana modelo de um bloco. */
export function TreinoDoDiaModal({ dia, treinos, treinoAtualId, onEscolher, onFechar }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  if (!dia) return null;
  const arquivado = treinos.find((tr) => tr.arquivado && tr.id === treinoAtualId);

  const opcoes: { id: string | null; nome: string }[] = [
    { id: null, nome: t('treinos.plano.semTreino') },
    ...treinos.filter((tr) => !tr.arquivado).map((tr) => ({ id: tr.id, nome: tr.name })),
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onFechar}>
      <Pressable style={styles.fundo} onPress={onFechar}>
        <Pressable style={styles.folha} onPress={() => undefined}>
          <Text style={styles.titulo}>{t('plano.editor.escolherTreino', { dia })}</Text>
          <ScrollView style={styles.lista}>
            {arquivado ? (
              <View accessible accessibilityLabel={`${arquivado.name}, ${t('treinos.list.arquivo.arquivado')}`}
                accessibilityState={{ selected: true }} style={[styles.opcao, styles.opcaoAtiva]}>
                <Text style={[styles.opcaoTexto, styles.opcaoTextoAtivo]}>{arquivado.name}</Text>
                <Text style={[styles.opcaoTexto, styles.opcaoTextoAtivo]}>{t('treinos.list.arquivo.arquivado')}</Text>
              </View>
            ) : null}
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
    opcao: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, marginBottom: 6, backgroundColor: c.cardAlt, minHeight: 48, justifyContent: 'center' },
    opcaoAtiva: { backgroundColor: c.accent },
    opcaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '600' },
    opcaoTextoAtivo: { color: c.accentText, fontWeight: '800' },
    pressed: { opacity: 0.7 },
    cancelar: { alignSelf: 'flex-end', paddingVertical: 8, paddingHorizontal: 12, minHeight: 48, justifyContent: 'center' },
    cancelarTexto: { color: c.accentInk, fontSize: 14, fontWeight: '700' },
  });
}
