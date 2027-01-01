import { type ReactNode, useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { useTheme } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Oculta o botão de cancelar — vira um aviso com um único botão (estilo "OK"). */
  hideCancel?: boolean;
  /** Entre a mensagem e os botões: aviso extra, caixa de seleção. */
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Diálogo de confirmação com o visual do app, no lugar do Alert nativo. */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  hideCancel = false,
  children,
  onConfirm,
  onCancel,
}: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const resolvedCancelLabel = cancelLabel ?? t('common.back');

  const corpo = (
    <>
      <Text style={styles.title}>{title}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
    </>
  );

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <Pressable accessible={false} style={styles.overlay} onPress={onCancel}>
        <Pressable accessible={false} style={styles.card} onPress={() => {}}>
          {/* Com fonte grande o corpo rola e os botões continuam na tela. */}
          {children ? (
            <ScrollView style={styles.corpo} contentContainerStyle={styles.conteudo}>{corpo}{children}</ScrollView>
          ) : (
            <View style={[styles.corpo, styles.conteudo]}>{corpo}</View>
          )}
          <View style={styles.buttonRow}>
            {!hideCancel ? (
              <Pressable
                accessibilityRole="button"
                onPress={onCancel}
                style={({ pressed }) => [styles.cancelBtn, pressed ? styles.cancelBtnPressed : null]}
              >
                <Text style={styles.cancelBtnText}>{resolvedCancelLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.confirmBtn,
                destructive ? styles.confirmBtnDestructive : null,
                pressed ? { opacity: 0.85 } : null,
              ]}
            >
              <Text style={[styles.confirmBtnText, destructive ? styles.confirmBtnTextDestructive : null]}>
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: c.overlay,
      justifyContent: 'center',
      paddingHorizontal: 28,
    },
    card: {
      backgroundColor: c.card,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: c.cardBorder,
      padding: 22,
      gap: 10,
      maxHeight: '90%',
    },
    corpo: { flexGrow: 0, flexShrink: 1, overflow: 'hidden' },
    conteudo: { gap: 10 },
    title: { color: c.textPrimary, fontSize: 18, fontWeight: '800' },
    message: { color: c.textSecondary, fontSize: 14, lineHeight: 21 },
    buttonRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
    cancelBtn: {
      flex: 1,
      minHeight: 48,
      justifyContent: 'center',
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      backgroundColor: c.cardAlt,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    cancelBtnText: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    cancelBtnPressed: { opacity: c.pressedOpacity },
    confirmBtn: {
      flex: 1,
      minHeight: 48,
      justifyContent: 'center',
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      backgroundColor: c.accent,
    },
    confirmBtnDestructive: { backgroundColor: c.error },
    confirmBtnText: { color: c.accentText, fontSize: 14, fontWeight: '800' },
    confirmBtnTextDestructive: { color: c.errorText },
  });
}
