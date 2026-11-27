import type { PedidoCadastroProfissional } from '@academia/contracts';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import type { CadastroProfissionalApi } from '../../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale, useT } from '../shared/i18n';
import { formatFullDate } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { FormularioCadastroProfissional } from './FormularioCadastroProfissional';

export type CadastroProfissionalClient = Pick<CadastroProfissionalApi, 'consultar' | 'solicitar'>;

interface Props {
  client: CadastroProfissionalClient;
  email: string | null;
  approvedContent?: ReactNode;
}

type Consulta =
  | { estado: 'carregando' }
  | { estado: 'erro' }
  | { estado: 'consultado'; pedido: PedidoCadastroProfissional | null };

export function CadastroProfissionalSection({ client, email, approvedContent }: Props) {
  const [aberto, setAberto] = useState(false);
  const t = useT();
  const styles = makeStyles(useTheme());
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={styles.titulo}>{t('cadastroProfissional.titulo')}</Text>
      {email ? (
        <SecondaryButton
          label={t(aberto ? 'cadastroProfissional.fechar' : 'cadastroProfissional.abrir')}
          onPress={() => setAberto(!aberto)}
        />
      ) : <Text style={styles.texto}>{t('cadastroProfissional.entrar')}</Text>}
      {aberto && email ? <CadastroProfissionalConteudo client={client} email={email} approvedContent={approvedContent} /> : null}
    </ContentCard>
  );
}

function CadastroProfissionalConteudo({ client, email, approvedContent }: Props & { email: string }) {
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const t = useT();
  const styles = makeStyles(useTheme());

  const consultar = useCallback(async () => {
    setConsulta({ estado: 'carregando' });
    try {
      setConsulta({ estado: 'consultado', pedido: await client.consultar(email) });
    } catch {
      setConsulta({ estado: 'erro' });
    }
  }, [client, email]);

  useEffect(() => { void consultar(); }, [consultar]);

  if (consulta.estado === 'carregando') {
    return <Text accessibilityLiveRegion="polite" style={styles.texto}>{t('cadastroProfissional.carregando')}</Text>;
  }
  if (consulta.estado === 'erro') {
    return (
      <>
        <Text accessibilityRole="alert" style={styles.erro}>{t('cadastroProfissional.erroConsulta')}</Text>
        <SecondaryButton label={t('cadastroProfissional.tentarNovamente')} onPress={() => { void consultar(); }} />
      </>
    );
  }
  if (consulta.pedido) return (
    <>
      <SituacaoCadastro pedido={consulta.pedido} atualizar={consultar} />
      {consulta.pedido.estado === 'APROVADO' ? approvedContent : null}
    </>
  );

  return (
    <FormularioCadastroProfissional
      enviar={(dados) => client.solicitar(email, dados)}
      onEnviado={(pedido) => setConsulta({ estado: 'consultado', pedido })}
    />
  );
}

function SituacaoCadastro({ pedido, atualizar }: { pedido: PedidoCadastroProfissional; atualizar: () => Promise<void> }) {
  const t = useT();
  const locale = useLocale();
  const styles = makeStyles(useTheme());
  return (
    <>
      <Text accessibilityLiveRegion="polite" style={styles.titulo}>
        {t(`cadastroProfissional.estado.${pedido.estado}`)}
      </Text>
      <Text style={styles.texto}>{t(`cadastroProfissional.detalhe.${pedido.estado}`)}</Text>
      <Text style={styles.texto}>{pedido.nome}</Text>
      <Text style={styles.texto}>{pedido.numeroRegistro} · {pedido.conselhoRegional}</Text>
      <Text style={styles.texto}>
        {t('cadastroProfissional.solicitadoEm', { data: formatFullDate(new Date(pedido.solicitadoEm), locale) })}
      </Text>
      {pedido.revisadoEm ? (
        <Text style={styles.texto}>
          {t('cadastroProfissional.revisadoEm', { data: formatFullDate(new Date(pedido.revisadoEm), locale) })}
        </Text>
      ) : null}
      <SecondaryButton label={t('cadastroProfissional.atualizar')} onPress={() => { void atualizar(); }} />
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 15 },
    erro: { color: c.error, fontSize: 14 },
  });
}
