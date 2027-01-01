import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme';

import { Chevron } from './Chevron';

/** Use por `JanelaDoApp`, que dá a margem da barra de status. O topo escuro das telas abertas em janela: voltar à esquerda, ação opcional à direita e o título abaixo. */
export function TopoDaJanela({ titulo, voltar, onVoltar, acao }: {
  titulo?: string;
  /** Nome do botão; sem ele, o topo só tem o título. */
  voltar?: string;
  onVoltar: () => void;
  acao?: ReactNode;
}) {
  const c = useTheme();
  const styles = makeStyles(c);
  return (
    <View style={[styles.cabecalho, titulo ? styles.comTitulo : null]}>
      {voltar ? (
        <View style={styles.linha}>
          <Pressable accessibilityRole="button" onPress={onVoltar} style={({ pressed }) => [styles.voltar, pressed ? styles.pressionado : null]}>
            <Chevron cor={c.heroSubtext} direcao="esquerda" />
            {/* A seta já está desenhada: a do texto comum "← Voltar" sai. */}
            <Text style={styles.voltarTexto}>{voltar.replace(/^←\s*/, '')}</Text>
          </Pressable>
          {acao}
        </View>
      ) : null}
      {titulo ? <Text accessibilityRole="header" style={styles.titulo}>{titulo}</Text> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    // O mesmo topo escuro do app: os ícones claros da barra de status continuam legíveis.
    cabecalho: { backgroundColor: c.tabBar, paddingHorizontal: 20, paddingTop: 6 },
    comTitulo: { paddingBottom: 14 },
    linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    voltar: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, minWidth: 48, paddingHorizontal: 4 },
    voltarTexto: { flexShrink: 1, color: c.heroSubtext, fontSize: 15, fontWeight: '700' },
    // O mesmo retorno de toque dos outros "Voltar" do app.
    pressionado: { opacity: 0.6 },
    titulo: { color: c.tabBarText, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  });
}
