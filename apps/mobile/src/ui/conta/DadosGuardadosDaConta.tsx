import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ContaGuardada, ContaNaNuvem } from '../../application/auth/contaNaNuvem';
import { DangerButton } from '../shared/components/DangerButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { contaText } from './translations';

type Acoes = Pick<ContaNaNuvem, 'guardadas' | 'apagarGuardados'>;

/**
 * Sem sessão: o que ficou no aparelho de uma conta que o servidor recusou, e que pode ter sido excluída em outro lugar.
 * Com uma entrada em curso não dá para apagar: pode ser essa a conta que está voltando.
 */
export function DadosGuardadosDaConta({ acoes, entrando }: { acoes: Acoes; entrando: boolean }) {
  const text = contaText[useLocale()];
  const styles = makeStyles(useTheme());
  const [contas, setContas] = useState<ContaGuardada[]>([]);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);
  const [falhou, setFalhou] = useState(false);

  const reler = useCallback(() => acoes.guardadas().then(setContas, () => undefined), [acoes]);
  useEffect(() => { void reler(); }, [reler]);

  const apagar = async (conta: string) => {
    setApagando(true);
    setFalhou(!await acoes.apagarGuardados(conta).catch(() => false));
    await reler();
    setConfirmando(null);
    setApagando(false);
  };

  return (
    <>
      {falhou ? <Text accessibilityRole="alert" style={styles.erro}>{text.falhas.apagarGuardados}</Text> : null}
      {contas.map(({ conta, email, exclusaoPedida }) => (
        <View key={conta} style={styles.grupo}>
          <Text style={styles.apoio}>{exclusaoPedida ? text.guardadosComExclusaoPedida(email) : text.guardados(email)}</Text>
          {confirmando === conta ? (
            <>
              <Text style={styles.destaque}>{text.apagarGuardadosAviso}</Text>
              <DangerButton label={text.apagarAgora} disabled={apagando || entrando} onPress={() => { void apagar(conta); }} />
              <SecondaryButton label={text.cancelar} disabled={apagando} onPress={() => setConfirmando(null)} />
            </>
          ) : <DangerButton label={text.apagarGuardados} disabled={apagando || entrando} onPress={() => setConfirmando(conta)} />}
        </View>
      ))}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 6 },
    apoio: { fontSize: 13, lineHeight: 18, color: c.textSecondary },
    destaque: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: c.textPrimary },
    erro: { fontSize: 14, color: c.error },
  });
}
