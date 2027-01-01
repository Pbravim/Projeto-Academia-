import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { AvisosExercicioRenomeado, ExercicioRenomeado } from '../../../domain/exercises/repositories/AvisosExercicioRenomeado';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import { exerciseNameLabel } from '../exerciseNameLabel';

interface Props {
  avisos: AvisosExercicioRenomeado | undefined;
  logger: AppLogger;
  /** Aba aberta: a cada troca confere de novo, porque o sync também pode renomear. */
  modulo: string;
}

/** Exercícios do usuário que o catálogo fez mudar de nome. Fica no topo das abas, sem cobrir nada, até ser dispensado. */
export function AvisoExerciciosRenomeados({ avisos, logger, modulo }: Props) {
  const [renomeados, setRenomeados] = useState<ExercicioRenomeado[]>([]);

  useEffect(() => {
    if (!avisos) return undefined;
    let ativo = true;
    const conferir = () => {
      avisos.pendentes()
        .then((lista) => { if (ativo) setRenomeados(lista); })
        .catch((erro: unknown) => logger.error('exercicio_renomeado.leitura_falhou', erro));
    };
    conferir();
    const parar = avisos.acompanhar(conferir);
    return () => { ativo = false; parar(); };
  }, [avisos, logger, modulo]);

  if (!avisos || renomeados.length === 0) return null;

  const dispensar = () => {
    setRenomeados([]);
    avisos.dispensar(renomeados).catch((erro: unknown) => logger.error('exercicio_renomeado.dispensa_falhou', erro));
  };
  return <Aviso renomeados={renomeados} onDispensar={dispensar} />;
}

function Aviso({ renomeados, onDispensar }: { renomeados: ExercicioRenomeado[]; onDispensar: () => void }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <View testID="exercicios-renomeados" accessibilityLiveRegion="polite" style={styles.faixa}>
      <View style={styles.aviso}>
        <ScrollView style={styles.lista} contentContainerStyle={styles.textos}>
          {renomeados.map(({ exercicioId, nomeAntigo, nomeNovo }) => (
            <Text key={exercicioId} style={styles.texto}>
              {t('exercises.renomeado.aviso', { antigo: exerciseNameLabel(nomeAntigo), novo: exerciseNameLabel(nomeNovo) })}
            </Text>
          ))}
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={onDispensar} style={({ pressed }) => [styles.botao, pressed ? styles.pressionado : null]}>
          <Text style={styles.botaoTexto}>{t('exercises.renomeado.dispensar')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    faixa: { paddingHorizontal: 20, paddingVertical: 8, backgroundColor: c.background },
    aviso: {
      paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4,
      borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card,
    },
    // Muitos de uma vez rolam aqui dentro: o aviso não pode tomar a tela.
    lista: { maxHeight: 180, flexGrow: 0 },
    textos: { gap: 8 },
    texto: { color: c.textPrimary, fontSize: 14, lineHeight: 20 },
    botao: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-end', paddingHorizontal: 12 },
    botaoTexto: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
    pressionado: { opacity: c.pressedOpacity },
  });
}
