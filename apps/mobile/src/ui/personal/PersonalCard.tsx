import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { PersonalDoAluno } from '../../application/prescricoes/SituacaoDoPersonal';
import { ConversaAcompanhamento } from '../chat-acompanhamento/ConversaAcompanhamento';
import type { ChatClient } from '../chat-acompanhamento/useConversaAcompanhamento';
import { type ApiDasFichas, FichasRecebidasModal, type SessaoNormalDaFicha, useAvisosDasFichas } from '../prescricoes/PrescricoesRecebidas';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

interface Props {
  personais: PersonalDoAluno[];
  chat: ChatClient;
  fichas: ApiDasFichas;
  sessaoNormal?: SessaoNormalDaFicha;
}

/** Atalhos para o personal no início da aba Sessão. Sem vínculo ativo, não existe. */
export function PersonalCard(props: Props) {
  return props.personais.length ? <Conteudo {...props} /> : null;
}

function Conteudo({ personais, chat, fichas, sessaoNormal }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [aberto, setAberto] = useState(false);
  const temNovidade = useAvisosDasFichas(fichas).length > 0;

  return (
    <View testID="personal-card" style={styles.card}>
      {personais.map(({ vinculoId, nome }) => (
        <View key={vinculoId} style={styles.personal}>
          <Text accessibilityRole="header" style={styles.titulo}>
            {nome ? t('sessao.personal.titulo', { nome }) : t('sessao.personal.semNome')}
          </Text>
          <ConversaAcompanhamento api={chat} id={vinculoId} papel="aluno" nome={nome ?? t('sessao.personal.semNome')} historico={false}
            rotuloVoltar={t('sessao.personal.voltar')} />
        </View>
      ))}
      <SecondaryButton label={t('sessao.personal.fichas')} onPress={() => setAberto(true)} />
      {temNovidade ? <Text accessibilityLiveRegion="polite" style={styles.novidade}>{t('sessao.personal.novidade')}</Text> : null}
      {aberto ? <FichasRecebidasModal api={fichas} sessaoNormal={sessaoNormal} onClose={() => setAberto(false)} /> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: c.cardBorder, gap: 10 },
    personal: { gap: 10 },
    titulo: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    novidade: { color: c.accentInk, fontSize: 14, fontWeight: '700' },
  });
}
