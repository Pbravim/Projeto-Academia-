import type { AcessoAssinaturaProfissional } from '@academia/contracts';
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { type AssinaturaProfissionalClient, AssinaturaProfissionalSection } from './AssinaturaProfissionalSection';
import { transicaoPilotoText } from './transicaoPilotoText';
import { assinaturaText } from './translations';

interface Props {
  assinatura?: AssinaturaProfissionalClient;
  /** Saldo da Cota profissional de IA: informativo, nunca suspenso por aqui. */
  cotaIa?: ReactNode;
  /** Emissão de convites: abre vínculo novo, suspensa desde o Prazo de tolerância. */
  convites?: ReactNode;
  /** Publicação de fichas: atendimento aos alunos atuais, suspensa só no Modo de consulta. */
  fichas?: ReactNode;
}

/**
 * Ações de atendimento da área profissional sob o acesso que a assinatura confere. O servidor é
 * quem decide (e recusa a operação suspensa); aqui a ação aparece desabilitada, com o motivo.
 * Sem assinatura contratada o servidor não informa acesso e nada é suspenso.
 */
export function AtendimentoProfissional({ assinatura, cotaIa, convites, fichas }: Props) {
  const locale = useLocale();
  const text = assinaturaText[locale];
  const styles = makeStyles(useTheme());
  const [acesso, setAcesso] = useState<AcessoAssinaturaProfissional>();
  const [transicaoPiloto, setTransicaoPiloto] = useState(false);
  // Na transição do piloto a suspensão é a mesma; muda o motivo (contratar, não renovar).
  const motivo = transicaoPiloto ? transicaoPilotoText[locale] : text;
  const [falhou, setFalhou] = useState(false);
  const restrito = acesso === 'em-tolerancia' || acesso === 'em-consulta' ? acesso : undefined;
  const emConsulta = restrito === 'em-consulta';

  return (
    <>
      {assinatura ? <AssinaturaProfissionalSection api={assinatura} onAcesso={setAcesso} onTransicaoPiloto={setTransicaoPiloto} onFalha={setFalhou} /> : null}
      {/* Sem resposta nada é travado (o servidor recusa o que estiver suspenso), mas a incerteza é dita; a seção acima oferece a nova tentativa. */}
      {falhou && (convites || fichas) ? <Text accessibilityRole="alert" style={styles.motivo}>{text.acessoNaoConfirmado}</Text> : null}
      {cotaIa}
      {convites && restrito ? <AcaoSuspensa acao={text.acaoConvite} motivo={motivo.motivoConvite[restrito]} /> : convites}
      {fichas && emConsulta ? <AcaoSuspensa acao={text.acaoFicha} motivo={motivo.motivoFicha} /> : fichas}
      {/* A proposta de plano semanal mora junto da publicação de fichas e é suspensa com ela. */}
      {fichas && emConsulta ? <AcaoSuspensa acao={text.acaoPlano} motivo={motivo.motivoPlano} /> : null}
    </>
  );
}

function AcaoSuspensa({ acao, motivo }: { acao: string; motivo: string }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.suspensa}>
      <SecondaryButton label={acao} disabled onPress={() => undefined} />
      <Text accessibilityLiveRegion="polite" style={styles.motivo}>{motivo}</Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    suspensa: { gap: 6 },
    motivo: { fontSize: 14, color: c.textSecondary },
  });
}
