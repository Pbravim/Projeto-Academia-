import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { generateId } from '../../shared/utils/generateId';
import { FaixaDaBarraDoSistema } from '../shared/components/FaixaDaBarraDoSistema';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { avaliacaoText } from './translations';

export interface MidiaProtegida { tipo: 'image/jpeg' | 'image/png'; bytes: Uint8Array }

/**
 * Visualização temporária de uma foto privada (#92): busca o binário autenticado só ao abrir,
 * grava num arquivo descartável do cache e o apaga ao fechar, desmontar (troca de conta ou de
 * escopo) ou quando o app sai do primeiro plano. Nada é guardado entre aberturas.
 */
export function FotoProtegida({ rotulo, carregar }: { rotulo: string; carregar: () => Promise<MidiaProtegida> }) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [aberta, setAberta] = useState(false);
  const [origem, setOrigem] = useState<string>();
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const leitor = useRef(carregar);
  leitor.current = carregar;

  useEffect(() => {
    if (!aberta) return undefined;
    let vigente = true;
    let arquivo: File | undefined;
    const buscar = async () => {
      const midia = await leitor.current();
      if (!vigente) return;
      if (midia.tipo !== 'image/jpeg' && midia.tipo !== 'image/png') throw new Error('Formato inválido');
      arquivo = new File(Paths.cache, `avaliacao-${generateId()}.${midia.tipo === 'image/png' ? 'png' : 'jpg'}`);
      arquivo.create();
      arquivo.write(midia.bytes);
      setOrigem(arquivo.uri);
      setErro(false);
    };
    setOrigem(undefined);
    setErro(false);
    void buscar().catch(() => { if (vigente) setErro(true); });
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') {
        vigente = false;
        setOrigem(undefined);
        setAberta(false);
      }
    });
    return () => {
      vigente = false;
      assinatura.remove();
      try { if (arquivo?.exists) arquivo.delete(); } catch { /* Cache temporário do sistema. */ }
    };
  }, [aberta, tentativa]);

  return (
    <>
      <SecondaryButton label={rotulo} onPress={() => setAberta(true)} />
      <Modal visible={aberta} animationType="fade" onRequestClose={() => setAberta(false)}>
        <SafeAreaView accessibilityViewIsModal style={styles.visualizador}>
          {origem ? <Image source={{ uri: origem }} accessibilityLabel={rotulo} contentFit="contain" cachePolicy="none"
            style={styles.foto} /> : null}
          {!origem && erro ? <Text accessibilityRole="alert" style={styles.texto}>{text.erroFotoLeitura}</Text> : null}
          {!origem && !erro ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text> : null}
          {!origem && erro ? <SecondaryButton label={text.repetir} onPress={() => setTentativa((n) => n + 1)} /> : null}
          <SecondaryButton label={text.fecharFoto} onPress={() => { setAberta(false); setOrigem(undefined); }} />
          <FaixaDaBarraDoSistema sobreposta />
        </SafeAreaView>
      </Modal>
    </>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    visualizador: { flex: 1, justifyContent: 'center', gap: 16, padding: 20, backgroundColor: c.card },
    foto: { width: '100%', height: '70%' },
    texto: { color: c.textPrimary, fontSize: 15 },
  });
}
