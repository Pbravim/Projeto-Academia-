import type { PedidoCadastroProfissional } from '@academia/contracts';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import type { CadastroProfissionalApi } from '../../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { FormularioCadastroProfissional } from './FormularioCadastroProfissional';
import { SituacaoCadastro } from './SituacaoCadastro';

export type CadastroProfissionalClient = Pick<
CadastroProfissionalApi, 'consultar' | 'solicitar' | 'reapresentar' | 'abrirCip' | 'encerrar'
>;

interface Props {
  client: CadastroProfissionalClient;
  email: string | null;
  atendimentoContent?: ReactNode;
}

type Consulta =
  | { estado: 'carregando' }
  | { estado: 'erro' }
  | { estado: 'consultado'; pedido: PedidoCadastroProfissional | null };

export function CadastroProfissionalSection({ client, email, atendimentoContent }: Props) {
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
      {aberto && email ? <CadastroProfissionalConteudo client={client} email={email} atendimentoContent={atendimentoContent} /> : null}
    </ContentCard>
  );
}

function CadastroProfissionalConteudo({ client, email, atendimentoContent }: Props & { email: string }) {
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
  const onEnviado = (pedido: PedidoCadastroProfissional) => setConsulta({ estado: 'consultado', pedido });
  if (consulta.pedido) {
    return (
      <>
        <SituacaoCadastro
          key={`${consulta.pedido.rodada ?? 1}:${consulta.pedido.estado}`}
          pedido={consulta.pedido}
          client={client}
          email={email}
          atualizar={consultar}
          onAlterado={onEnviado}
        />
        {consulta.pedido.acessoProfissional === 'ATENDIMENTO' ? atendimentoContent : null}
      </>
    );
  }

  return (
    <FormularioCadastroProfissional
      enviar={(dados) => client.solicitar(email, dados)}
      onEnviado={onEnviado}
    />
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    titulo: { color: c.textPrimary, fontSize: 17, fontWeight: '700' },
    texto: { color: c.textSecondary, fontSize: 15 },
    erro: { color: c.error, fontSize: 14 },
  });
}
