import type { PedidoCadastroProfissional } from '@academia/contracts';
import { StyleSheet, Text } from 'react-native';

import { useLocale, useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

export function SituacaoCref({ pedido }: { pedido: PedidoCadastroProfissional }) {
  const t = useT();
  const locale = useLocale();
  const styles = makeStyles(useTheme());
  if (!pedido.acessoProfissional) return null;
  const formatar = (dia: string) => new Date(`${dia}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC' });

  return (
    <>
      <Text accessibilityLiveRegion="polite" style={styles.acesso}>
        {t(`cadastroProfissional.acesso.${pedido.acessoProfissional}`)}
      </Text>
      {pedido.motivoRevalidacao ? (
        <Text style={styles.texto}>{t(`cadastroProfissional.revisaoCref.${pedido.motivoRevalidacao}`)}</Text>
      ) : null}
      {pedido.validadeCip ? (
        <Text style={styles.texto}>{t('cadastroProfissional.validadeCip', { data: formatar(pedido.validadeCip) })}</Text>
      ) : null}
      {pedido.revisaoAnualEm ? (
        <Text style={styles.texto}>{t('cadastroProfissional.revisaoAnualEm', { data: formatar(pedido.revisaoAnualEm) })}</Text>
      ) : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    acesso: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 15 },
  });
}
