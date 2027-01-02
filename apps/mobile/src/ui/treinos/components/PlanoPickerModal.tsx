import { useEffect,useMemo, useRef } from 'react';
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import type { DiasConectados } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { FaixaDaBarraDoSistema } from '../../shared/components/FaixaDaBarraDoSistema';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  dia: DiaSemana | null;
  treinos: TreinoPrimitives[];
  treinosVazios: Set<string>;
  treinoAtualId: string | null;
  diasConectados?: DiasConectados;
  onSelect: (treinoId: string | null) => Promise<void>;
  onClose: () => void;
}

export function PlanoPickerModal({ dia, treinos, treinosVazios, treinoAtualId, diasConectados, onSelect, onClose }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (dia) translateY.setValue(0);
    // translateY vem de useRef(...).current: identidade estável por toda a vida
    // do componente, então incluí-lo não muda quando o efeito roda.
  }, [dia, translateY]);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) => gs.dy > 8,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > 0) translateY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 100) {
          Animated.timing(translateY, { toValue: 600, duration: 200, useNativeDriver: true }).start(() => {
            translateY.setValue(0);
            onCloseRef.current();
          });
        } else {
          Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
        }
      },
    })
  ).current;

  if (!dia) return null;
  const diaConectado = diasConectados?.[dia];
  // Dia conectado sem ficha é o descanso prescrito pelo personal, como no cartão da semana.
  const nomeConectado = diaConectado?.nome
    || (diaConectado && !diaConectado.prescricaoId ? t('treinos.plano.descanso') : null);
  const semTreinoAtivo = !diaConectado && treinoAtualId === null;
  // O arquivado não é opção, mas o dia ainda aponta para ele: aparece marcado numa linha que não grava.
  const arquivado = diaConectado ? undefined : treinos.find((tr) => tr.arquivado && tr.id === treinoAtualId);
  const linhaFixa = nomeConectado
    ? { nome: nomeConectado }
    : arquivado && { nome: arquivado.name, detalhe: t('treinos.list.arquivo.arquivado') };
  // Tocar no que já está marcado só fecha: gravar de novo apagaria o dia conectado.
  const escolher = (treinoId: string | null, marcada: boolean) => {
    if (marcada) onClose();
    else void onSelect(treinoId);
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
          <Pressable style={styles.dragArea} onPress={onClose} {...panResponder.panHandlers}>
            <View style={styles.handle} />
            <Text style={styles.title}>{t(`treinos.plano.dia.${dia}`)}</Text>
          </Pressable>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
            {linhaFixa ? <Opcao {...linhaFixa} marcada styles={styles} /> : null}
            <Opcao
              nome={t('treinos.plano.semTreino')}
              marcada={semTreinoAtivo}
              onPress={() => escolher(null, semTreinoAtivo)}
              styles={styles}
            />

            {treinos.filter((treino) => !treino.arquivado).map((treino) => {
              const active = !diaConectado && treinoAtualId === treino.id;
              const vazio = treinosVazios.has(treino.id);
              // O já marcado continua tocável mesmo vazio: o toque só fecha.
              const bloqueada = vazio && !active;
              return (
                <Opcao
                  key={treino.id}
                  nome={treino.name}
                  detalhe={vazio ? t('treinos.plano.adicioneExerciciosPrimeiro') : (treino.objetivo ?? '')}
                  marcada={active}
                  bloqueada={bloqueada}
                  onPress={() => { if (!bloqueada) escolher(treino.id, active); }}
                  styles={styles}
                />
              );
            })}
          </ScrollView>
        </Animated.View>
        <FaixaDaBarraDoSistema />
      </View>
    </Modal>
  );
}

interface OpcaoProps {
  nome: string;
  detalhe?: string;
  marcada: boolean;
  bloqueada?: boolean;
  /** Sem ele a linha só informa o estado atual do dia. */
  onPress?: () => void;
  styles: ReturnType<typeof makeStyles>;
}

function Opcao({ nome, detalhe, marcada, bloqueada = false, onPress, styles }: OpcaoProps) {
  const rotulo = [nome, detalhe].filter(Boolean).join(', ');
  const conteudo = (
    <>
      <View style={styles.rowInfo}>
        <Text style={[styles.rowText, marcada ? styles.rowTextActive : null, bloqueada ? styles.rowTextDisabled : null]} numberOfLines={1}>
          {nome}
        </Text>
        {detalhe === undefined ? null : <Text style={styles.rowMeta} numberOfLines={1}>{detalhe}</Text>}
      </View>
      {marcada ? <Text style={styles.check}>✓</Text> : null}
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={rotulo} accessibilityState={{ selected: marcada }} style={styles.row}>
        {conteudo}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ selected: marcada, disabled: bloqueada }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !bloqueada && pressed ? styles.rowPressed : null, bloqueada ? styles.rowDisabled : null]}
    >
      {conteudo}
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    backdrop: { flex: 1 },
    sheet: { backgroundColor: c.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '70%', paddingBottom: 32 },
    dragArea: { paddingBottom: 4 },
    handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.cardBorder, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
    title: { color: c.textPrimary, fontSize: 17, fontWeight: '800', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.cardBorder },
    list: { paddingVertical: 8 },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.cardBorder },
    rowPressed: { backgroundColor: c.cardAlt },
    rowInfo: { flex: 1 },
    rowText: { color: c.textPrimary, fontSize: 15, fontWeight: '600' },
    rowTextActive: { color: c.accentInk, fontWeight: '800' },
    rowMeta: { color: c.textSecondary, fontSize: 12, marginTop: 2 },
    rowDisabled: { opacity: 0.45 },
    rowTextDisabled: { color: c.textSecondary },
    check: { color: c.accentInk, fontSize: 17, fontWeight: '800', marginLeft: 12 },
  });
}
