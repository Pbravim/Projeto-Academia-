import type { PedidoCadastroProfissional } from '@academia/contracts';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale, useT } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import type { CadastroProfissionalClient } from './CadastroProfissionalSection';
import { EncerrarCadastro } from './EncerrarCadastro';
import { FormularioCadastroProfissional } from './FormularioCadastroProfissional';
import { SituacaoCref } from './SituacaoCref';
import { VisualizarCip } from './VisualizarCip';

interface Props {
  pedido: PedidoCadastroProfissional;
  email: string;
  client: CadastroProfissionalClient;
  atualizar: () => Promise<void>;
  onAlterado: (pedido: PedidoCadastroProfissional) => void;
}

export function SituacaoCadastro({ pedido, email, client, atualizar, onAlterado }: Props) {
  const t = useT();
  const locale = useLocale();
  const styles = makeStyles(useTheme());
  const [editando, setEditando] = useState(false);
  const revalidar = pedido.estado === 'APROVADO';
  const podeCorrigir = ['RECUSADO', 'DEVOLVIDO', 'CIP_SOLICITADA'].includes(pedido.estado);
  const data = (iso: string) => formatFullDate(new Date(iso), locale);

  return (
    <>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.titulo}>
        {t(`cadastroProfissional.estado.${pedido.estado}`)}
      </Text>
      <Text style={styles.texto}>{t(`cadastroProfissional.detalhe.${pedido.estado}`)}</Text>
      <SituacaoCref pedido={pedido} />
      {pedido.motivo ? <>
        <Text style={styles.rotulo}>{t('cadastroProfissional.motivo')}</Text>
        <Text style={styles.texto}>{pedido.motivo}</Text>
      </> : null}
      {editando ? (
        <FormularioCadastroProfissional
          pedido={pedido}
          enviar={(dados, cip) => client.reapresentar(email, { ...dados, rodada: pedido.rodada ?? 1 }, cip)}
          onEnviado={onAlterado}
        />
      ) : (
        <>
          <Text style={styles.texto}>{pedido.nome}</Text>
          <Text style={styles.texto}>{pedido.numeroRegistro} · {pedido.conselhoRegional}</Text>
          <Text style={styles.texto}>{t('cadastroProfissional.solicitadoEm', { data: data(pedido.solicitadoEm) })}</Text>
          {pedido.revisadoEm ? <Text style={styles.texto}>{t('cadastroProfissional.revisadoEm', { data: data(pedido.revisadoEm) })}</Text> : null}
          {pedido.encerradoEm ? <Text style={styles.texto}>{t('cadastroProfissional.encerradoEm', { data: data(pedido.encerradoEm) })}</Text> : null}
        </>
      )}
      {podeCorrigir || revalidar ? (
        <SecondaryButton
          label={t(editando ? 'cadastroProfissional.cancelarEdicao' : revalidar ? 'cadastroProfissional.revalidar' : 'cadastroProfissional.corrigir')}
          onPress={() => setEditando(!editando)}
        />
      ) : null}
      {pedido.temCip && !editando ? <VisualizarCip abrir={() => client.abrirCip(email, pedido.id)} /> : null}
      {!editando ? (
        <>
          <SecondaryButton label={t('cadastroProfissional.atualizar')} onPress={() => { void atualizar(); }} />
          {pedido.estado !== 'ENCERRADO' ? (
            <EncerrarCadastro
              temCip={Boolean(pedido.temCip)}
              encerrar={() => client.encerrar(email)}
              onEncerrado={onAlterado}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    rotulo: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 15 },
  });
}
