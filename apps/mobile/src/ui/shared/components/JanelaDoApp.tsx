import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { useAreaSegura } from '../areaSegura';
import { useTheme } from '../theme';

import { AreaComTeclado } from './AreaComTeclado';
import { AreaComTecladoSoAndroid } from './AreaComTecladoSoAndroid';
import { TopoDaJanela } from './TopoDaJanela';

/**
 * Tela aberta por cima do app, com a mesma moldura das abas: a faixa escura do topo e a faixa
 * escura de baixo, que cobre a área de gestos. O conteúdo fica entre as duas, no fundo do tema.
 */
export function JanelaDoApp({ visible = true, titulo, voltar, acao, rodape, teclado = 'soAndroid', coberta = false, onVoltar, children }: {
  visible?: boolean;
  /** Ausente quando o conteúdo já traz o próprio título: fica só a faixa. */
  titulo?: string;
  /** Nome do botão do topo; ausente quando a saída é uma escolha dentro do conteúdo. */
  voltar?: string;
  /** Botão do topo e voltar do Android. */
  onVoltar: () => void;
  acao?: ReactNode;
  /** Controles assentados na faixa de baixo, no lugar da barra de abas. */
  rodape?: ReactNode;
  /** `soAndroid`: o `ScrollView` da tela se ajusta sozinho no iOS. */
  teclado?: 'sempre' | 'soAndroid';
  /** Esconde a janela inteira sem descartar nada: fora do primeiro plano, ela não aparece nos apps recentes. */
  coberta?: boolean;
  children: ReactNode;
}) {
  const styles = makeStyles(useTheme());
  const { top, bottom } = useAreaSegura();
  const Area = teclado === 'sempre' ? AreaComTeclado : AreaComTecladoSoAndroid;
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onVoltar}>
      {/* A margem dos gestos fica fora da área do teclado: aberto, ele já a cobre. */}
      <View accessibilityViewIsModal style={[styles.janela, { paddingTop: top, paddingBottom: bottom + 4 }]}>
        <Area style={styles.area}>
          <TopoDaJanela titulo={titulo} voltar={voltar} onVoltar={onVoltar} acao={acao} />
          <View style={styles.conteudo}>{children}</View>
          <View style={styles.rodape}>{rodape}</View>
        </Area>
        {coberta ? <View style={styles.cobertura} /> : null}
      </View>
    </Modal>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    janela: { flex: 1, backgroundColor: c.tabBar },
    area: { flex: 1 },
    cobertura: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.background },
    conteudo: { flex: 1, backgroundColor: c.background },
    // As medidas da barra de abas em `MobileApp`.
    rodape: { backgroundColor: c.tabBar, paddingHorizontal: 12, paddingTop: 6 },
  });
}
