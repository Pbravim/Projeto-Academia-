import { type Ref, useMemo } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface Props {
  value: string;
  onChangeText: (texto: string) => void;
  editable: boolean;
  erro?: string | null;
  /** Sessão de ficha do personal: avisa que a carga não chega a ele. */
  avisarPersonal?: boolean;
  campoRef?: Ref<TextInput>;
}

/** Carga de quem pode usar peso, elástico ou cabo sem ser obrigado: vazio é "sem carga" (#286). */
export function CampoCargaOpcional({ value, onChangeText, editable, erro, avisarPersonal = false, campoRef }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.campo}>
      <Text style={styles.rotulo}>{t('sessao.common.cargaOpcionalLabel')}</Text>
      <TextInput
        ref={campoRef}
        accessibilityLabel={t('sessao.common.cargaOpcionalLabel')}
        style={[styles.entrada, erro ? styles.entradaComErro : null]}
        value={value}
        onChangeText={onChangeText}
        selectTextOnFocus
        keyboardType="decimal-pad"
        placeholder={t('sessao.common.cargaOpcionalPlaceholder')}
        placeholderTextColor={c.inputPlaceholder}
        textAlign="center"
        editable={editable}
      />
      <NotasDaCargaOpcional erro={erro} avisarPersonal={avisarPersonal} />
    </View>
  );
}

/** O que aparece logo abaixo do campo: o erro e o aviso de que o personal não recebe a carga (#292). */
export function NotasDaCargaOpcional({ erro, avisarPersonal }: Pick<Props, 'erro' | 'avisarPersonal'>) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <>
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text> : null}
      {avisarPersonal ? <Text style={styles.aviso}>{t('sessao.common.cargaNaoVaiAoPersonal')}</Text> : null}
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { gap: 8 },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    entrada: { minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 22, fontWeight: '700' },
    entradaComErro: { borderColor: c.error },
    erro: { color: c.error, fontSize: 13 },
    aviso: { color: c.textSecondary, fontSize: 13 },
  });
}
