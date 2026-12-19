import type { AcessoAssinaturaProfissional } from '@academia/contracts';
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { type AssinaturaProfissionalClient, AssinaturaProfissionalSection } from './AssinaturaProfissionalSection';
import { assinaturaText } from './translations';

interface Props {
  assinatura?: AssinaturaProfissionalClient;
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
export function AtendimentoProfissional({ assinatura, convites, fichas }: Props) {
  const text = assinaturaText[useLocale()];
  const [acesso, setAcesso] = useState<AcessoAssinaturaProfissional>();
  const restrito = acesso === 'em-tolerancia' || acesso === 'em-consulta' ? acesso : undefined;

  return (
    <>
      {assinatura ? <AssinaturaProfissionalSection api={assinatura} onAcesso={setAcesso} /> : null}
      {convites && restrito ? <AcaoSuspensa acao={text.acaoConvite} motivo={text.motivoConvite[restrito]} /> : convites}
      {fichas && restrito === 'em-consulta' ? <AcaoSuspensa acao={text.acaoFicha} motivo={text.motivoFicha} /> : fichas}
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
