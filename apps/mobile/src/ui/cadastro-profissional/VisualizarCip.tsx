import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

type Visualizacao =
  | { estado: 'fechada' | 'carregando' | 'erro' }
  | { estado: 'aberta'; uri: string };

export function VisualizarCip({ abrir }: { abrir: () => Promise<string> }) {
  const t = useT();
  const styles = makeStyles(useTheme());
  const [visualizacao, setVisualizacao] = useState<Visualizacao>({ estado: 'fechada' });

  async function visualizar() {
    setVisualizacao({ estado: 'carregando' });
    try {
      setVisualizacao({ estado: 'aberta', uri: await abrir() });
    } catch {
      setVisualizacao({ estado: 'erro' });
    }
  }

  if (visualizacao.estado === 'aberta') {
    return (
      <>
        <Image
          accessible
          accessibilityLabel={t('cadastroProfissional.imagemCip')}
          cachePolicy="none"
          source={{ uri: visualizacao.uri }}
          contentFit="contain"
          style={styles.imagem}
          onError={() => setVisualizacao({ estado: 'erro' })}
        />
        <SecondaryButton label={t('cadastroProfissional.fecharCip')} onPress={() => setVisualizacao({ estado: 'fechada' })} />
      </>
    );
  }
  const carregando = visualizacao.estado === 'carregando';
  return (
    <>
      {visualizacao.estado === 'erro' ? (
        <Text accessibilityRole="alert" style={styles.erro}>{t('cadastroProfissional.erroAbrirCip')}</Text>
      ) : null}
      <SecondaryButton
        disabled={carregando}
        label={t(carregando ? 'cadastroProfissional.carregandoCip' : 'cadastroProfissional.abrirCip')}
        onPress={() => { void visualizar(); }}
      />
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    imagem: { width: '100%', height: 300, backgroundColor: c.inputBg, borderRadius: 12 },
    erro: { color: c.error, fontSize: 14 },
  });
}
