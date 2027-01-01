import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chevron } from '../../shared/components/Chevron';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  id: string;
  titulo: string;
  subtitulo: string;
  meta: string | null;
  arquivado: boolean;
  menuAberto: boolean;
  /** O que está em curso NESTE treino. */
  emCurso: 'duplicar' | 'arquivar' | 'excluir' | null;
  /** Há uma ação em curso em algum treino da lista. */
  bloqueado: boolean;
  onAbrir: () => void;
  onAlternarMenu: () => void;
  onDuplicar: () => void;
  onArquivar: () => void;
  onExcluir: () => void;
}

/** Cartão de um treino na lista: o toque abre; duplicar, arquivar e excluir ficam no menu "mais ações". */
export function CartaoDoTreino({
  id, titulo, subtitulo, meta, arquivado, menuAberto, emCurso, bloqueado, onAbrir, onAlternarMenu, onDuplicar, onArquivar, onExcluir,
}: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const acaoArquivo = t(arquivado ? 'treinos.list.arquivo.restaurar' : 'treinos.list.arquivo.arquivar');
  // Com a ação em curso o menu continua à vista: é nele que aparece "Duplicando...".
  const visivel = menuAberto || emCurso !== null;

  return (
    <View testID={`treino-card-${id}`} style={styles.cartao}>
      <View style={styles.topo}>
        <Pressable accessibilityRole="link" onPress={onAbrir} style={({ pressed }) => [styles.conteudo, pressed ? styles.pressionado : null]}>
          <View style={styles.textos}>
            <Text style={styles.titulo}>{titulo}</Text>
            <Text style={styles.subtitulo}>{subtitulo}</Text>
            {meta ? <Text style={styles.meta}>{meta}</Text> : null}
          </View>
          <Chevron cor={c.textSecondary} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('treinos.list.maisAcoes', { nome: titulo })}
          accessibilityState={{ expanded: visivel }}
          onPress={onAlternarMenu}
          style={({ pressed }) => [styles.mais, visivel ? styles.maisAberto : null, pressed ? styles.pressionado : null]}
        >
          {[0, 1, 2].map((ponto) => <View key={ponto} style={styles.ponto} />)}
        </Pressable>
      </View>

      <View testID={`treino-menu-${id}`} style={[styles.menu, visivel ? null : styles.menuFechado]}>
        <Pressable accessibilityRole="button" onPress={onDuplicar} disabled={bloqueado}
          style={({ pressed }) => [styles.acao, pressed ? styles.pressionado : null, emCurso === 'duplicar' ? styles.emCurso : null]}>
          <Text style={styles.acaoTexto}>{emCurso === 'duplicar' ? t('treinos.list.duplicando') : t('treinos.list.duplicar')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`${acaoArquivo} ${titulo}`} onPress={onArquivar} disabled={bloqueado}
          style={({ pressed }) => [styles.acao, styles.separada, pressed ? styles.pressionado : null, emCurso === 'arquivar' ? styles.emCurso : null]}>
          <Text style={styles.acaoTexto}>{emCurso === 'arquivar' ? t('treinos.list.arquivo.salvando') : acaoArquivo}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onExcluir} disabled={bloqueado}
          style={({ pressed }) => [styles.acao, styles.separada, pressed ? styles.pressionado : null, emCurso === 'excluir' ? styles.emCurso : null]}>
          <Text style={[styles.acaoTexto, styles.acaoDestrutiva]}>{emCurso === 'excluir' ? t('treinos.list.excluindo') : t('common.delete')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    cartao: { borderRadius: 16, padding: 8, backgroundColor: c.cardAlt },
    topo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    conteudo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, padding: 8 },
    textos: { flex: 1, minWidth: 0, gap: 2 },
    titulo: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    subtitulo: { color: c.textLabel, fontSize: 14, fontWeight: '600' },
    meta: { color: c.textLabel, fontSize: 12 },
    mais: { width: 48, minHeight: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
    maisAberto: { backgroundColor: c.card },
    ponto: { width: 4, height: 4, borderRadius: 2, backgroundColor: c.textPrimary },
    menu: { marginTop: 4, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder, overflow: 'hidden' },
    // Fora da tela, do toque e do leitor de tela.
    menuFechado: { display: 'none' },
    acao: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12 },
    separada: { borderTopWidth: 1, borderTopColor: c.cardBorder },
    acaoTexto: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    acaoDestrutiva: { color: c.error },
    pressionado: { opacity: c.pressedOpacity },
    emCurso: { opacity: 0.5 },
  });
}
