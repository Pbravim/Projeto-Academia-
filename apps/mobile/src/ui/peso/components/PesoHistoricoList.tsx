import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { RegistroPesoCardViewModel } from '../presenters/buildPesoViewModel';

interface PesoHistoricoListProps {
  cards: RegistroPesoCardViewModel[];
  deletingId: string | null;
  editingId?: string | null;
  disabled?: boolean;
  /** Sem esta ação a lista não mostra o botão de editar. */
  onEdit?: (id: string) => void;
  onDelete: (id: string) => void;
}

/** Registros de peso, do mais novo ao mais antigo, com editar e excluir por linha. */
export function PesoHistoricoList({ cards, deletingId, editingId = null, disabled = false, onEdit, onDelete }: PesoHistoricoListProps) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <>
      {cards.map((card) => (
        <View key={card.id} style={[styles.card, editingId === card.id ? styles.cardEditing : null]}>
          <View style={styles.main}>
            <View style={styles.info}>
              <Text style={styles.peso}>{card.peso}</Text>
              <Text style={styles.data}>{card.data}</Text>
              {card.observacao ? <Text style={styles.observacao}>{card.observacao}</Text> : null}
            </View>
            <View style={styles.right}>
              {card.delta ? (
                <Text style={[styles.delta, card.pesoAumentou ? styles.deltaNegativo : styles.deltaPositivo]}>
                  {card.delta}
                </Text>
              ) : null}
              {card.somenteLeitura ? null : <View style={styles.actions}>
                {onEdit ? (
                  <Pressable
                    testID={`peso-editar-${card.id}`}
                    accessibilityRole="button"
                    onPress={() => onEdit(card.id)}
                    disabled={disabled || deletingId !== null}
                    style={({ pressed }) => [styles.editButton, pressed ? styles.pressed : null]}
                  >
                    <Text style={styles.editButtonText}>{t('peso.editar')}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onDelete(card.id)}
                  disabled={disabled || deletingId !== null}
                  style={({ pressed }) => [
                    styles.deleteButton,
                    pressed ? styles.pressed : null,
                    deletingId === card.id ? styles.deleteButtonLoading : null,
                  ]}
                >
                  <Text style={styles.deleteButtonText}>
                    {deletingId === card.id ? t('peso.excluindo') : t('common.delete')}
                  </Text>
                </Pressable>
              </View>}
            </View>
          </View>
        </View>
      ))}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.cardAlt, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: c.cardAlt },
    cardEditing: { borderColor: c.accent },
    main: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    info: { flexShrink: 1 },
    peso: { color: c.textPrimary, fontSize: 22, fontWeight: '800' },
    data: { color: c.textLabel, fontSize: 13, fontWeight: '600', marginTop: 2 },
    observacao: { color: c.textSecondary, fontSize: 12, marginTop: 2 },
    right: { alignItems: 'flex-end', gap: 8 },
    delta: { fontSize: 14, fontWeight: '700' },
    deltaPositivo: { color: c.success },
    deltaNegativo: { color: c.error },
    actions: { flexDirection: 'row', gap: 8 },
    editButton: {
      minHeight: 44, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center',
      backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder,
    },
    editButtonText: { color: c.textPrimary, fontSize: 12, fontWeight: '700' },
    deleteButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center', backgroundColor: c.errorBg },
    deleteButtonLoading: { opacity: 0.5 },
    deleteButtonText: { color: c.error, fontSize: 12, fontWeight: '700' },
    pressed: { opacity: 0.75 },
  });
}
