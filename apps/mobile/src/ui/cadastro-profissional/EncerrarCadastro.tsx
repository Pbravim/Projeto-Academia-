import type { PedidoCadastroProfissional } from '@academia/contracts';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

interface Props {
  temCip: boolean;
  encerrar: () => Promise<PedidoCadastroProfissional>;
  onEncerrado: (pedido: PedidoCadastroProfissional) => void;
}

export function EncerrarCadastro({ temCip, encerrar, onEncerrado }: Props) {
  const t = useT();
  const styles = makeStyles(useTheme());
  const [confirmando, setConfirmando] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const [falhou, setFalhou] = useState(false);

  async function confirmar() {
    setFalhou(false);
    setEncerrando(true);
    try {
      onEncerrado(await encerrar());
    } catch {
      setFalhou(true);
    } finally {
      setEncerrando(false);
    }
  }

  if (!confirmando) {
    return (
      <SecondaryButton label={t('cadastroProfissional.encerrar')} onPress={() => setConfirmando(true)} />
    );
  }
  return (
    <View style={styles.grupo}>
      <Text accessibilityLiveRegion="polite" style={styles.texto}>{t('cadastroProfissional.efeitoEncerramento')}</Text>
      {temCip ? <Text style={styles.texto}>{t('cadastroProfissional.exclusaoCip')}</Text> : null}
      {falhou ? <Text accessibilityRole="alert" style={styles.erro}>{t('cadastroProfissional.erroEncerrar')}</Text> : null}
      <SecondaryButton
        disabled={encerrando}
        label={t('cadastroProfissional.manterCadastro')}
        onPress={() => { setConfirmando(false); setFalhou(false); }}
      />
      <PrimaryButton
        disabled={encerrando}
        label={t(encerrando ? 'cadastroProfissional.encerrando' : 'cadastroProfissional.confirmarEncerramento')}
        onPress={() => { void confirmar(); }}
      />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 8 },
    texto: { color: c.textSecondary, fontSize: 15 },
    erro: { color: c.error, fontSize: 14 },
  });
}
