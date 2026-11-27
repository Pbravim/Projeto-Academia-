import { getDocumentAsync, type DocumentPickerAsset } from 'expo-document-picker';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  type AnexoCip, LIMITE_CIP_BYTES, TIPOS_CIP, type TipoCip,
} from '../../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

interface Props {
  arquivo?: AnexoCip;
  obrigatorio: boolean;
  mostrarObrigatorio: boolean;
  enviando: boolean;
  onArquivo: (arquivo?: AnexoCip) => void;
  onSelecionando: (selecionando: boolean) => void;
}

function tipoDaImagem(asset: DocumentPickerAsset): TipoCip | undefined {
  const tipo = TIPOS_CIP.find((valor) => valor === asset.mimeType);
  if (tipo) return tipo;
  if (asset.mimeType && asset.mimeType !== 'application/octet-stream') return undefined;
  if (/\.png$/i.test(asset.name)) return 'image/png';
  if (/\.jpe?g$/i.test(asset.name)) return 'image/jpeg';
  return undefined;
}

export function SeletorCip({ arquivo, obrigatorio, mostrarObrigatorio, enviando, onArquivo, onSelecionando }: Props) {
  const t = useT();
  const styles = makeStyles(useTheme());
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<'erroSelecionarCip' | 'formatoCip'>();

  async function selecionar() {
    setErro(undefined);
    setOcupado(true);
    onSelecionando(true);
    try {
      const resultado = await getDocumentAsync({ type: [...TIPOS_CIP], copyToCacheDirectory: false, base64: false });
      if (resultado.canceled) return;
      const [asset] = resultado.assets;
      if (asset?.file) URL.revokeObjectURL(asset.uri);
      const tipo = asset && tipoDaImagem(asset);
      if (!tipo || (asset.size !== undefined && (asset.size === 0 || asset.size > LIMITE_CIP_BYTES))) {
        setErro('formatoCip');
        return;
      }
      onArquivo({ nome: asset.name, uri: asset.uri, tipo, file: asset.file });
    } catch {
      setErro('erroSelecionarCip');
    } finally {
      setOcupado(false);
      onSelecionando(false);
    }
  }

  return (
    <View style={styles.campo}>
      <Text style={styles.rotulo}>{t(obrigatorio ? 'cadastroProfissional.cipObrigatoria' : 'cadastroProfissional.cipOpcional')}</Text>
      <Text style={styles.texto}>{t('cadastroProfissional.formatoCip')}</Text>
      {arquivo ? <Text accessibilityLiveRegion="polite" style={styles.texto}>{arquivo.nome}</Text> : null}
      <SecondaryButton
        disabled={ocupado || enviando}
        label={t(arquivo ? 'cadastroProfissional.trocarCip' : 'cadastroProfissional.selecionarCip')}
        onPress={() => { void selecionar(); }}
      />
      {arquivo ? (
        <SecondaryButton
          disabled={ocupado || enviando}
          label={t('cadastroProfissional.removerSelecaoCip')}
          onPress={() => { setErro(undefined); onArquivo(); }}
        />
      ) : null}
      {erro || (obrigatorio && mostrarObrigatorio) ? (
        <Text accessibilityRole="alert" style={styles.erro}>
          {t(`cadastroProfissional.${erro ?? 'faltaCip'}`)}
        </Text>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { gap: 8 },
    rotulo: { color: c.textPrimary, fontWeight: '700', fontSize: 14 },
    texto: { color: c.textSecondary, fontSize: 15 },
    erro: { color: c.error, fontSize: 14 },
  });
}
