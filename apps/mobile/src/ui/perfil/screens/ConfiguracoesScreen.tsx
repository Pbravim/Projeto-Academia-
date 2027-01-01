import { Ionicons } from '@expo/vector-icons';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Chevron } from '../../shared/components/Chevron';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { DangerButton } from '../../shared/components/DangerButton';
import { LanguagePickerModal } from '../../shared/components/LanguagePickerModal';
import { useLocale, useLocalePreference, useT } from '../../shared/i18n';
import { SUPPORTED_LANGUAGES } from '../../shared/i18n/languages';
import { useTabActive } from '../../shared/tabActivity';
import { type ThemePreference, useTheme, useThemePreference } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';

export interface ConfiguracoesProps {
  isExporting: boolean;
  isResetting: boolean;
  isBackingUp: boolean;
  isImporting: boolean;
  onExportar: () => Promise<void>;
  onReset: () => Promise<void>;
  onBackup: () => Promise<void>;
  onImport: () => void;
  /** Conta, backup na nuvem, vínculos e cadastro profissional. */
  backupSection?: ReactNode;
}

const TEMAS: { valor: Exclude<ThemePreference, 'system'>; icone: 'sunny' | 'moon'; rotulo: string }[] = [
  { valor: 'light', icone: 'sunny', rotulo: 'perfil.config.temaOptions.claro' },
  { valor: 'dark', icone: 'moon', rotulo: 'perfil.config.temaOptions.escuro' },
];

/** Tela de Configurações, aberta pela engrenagem do Perfil e no lugar dele. Apagar o histórico fica por último e sozinho. */
export function ConfiguracoesScreen({ onVoltar, backupSection, ...dados }: ConfiguracoesProps & { onVoltar: () => void }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const rolagem = useRef<ScrollView>(null);
  const abaAtiva = useTabActive();
  useFecharComVoltar(true, onVoltar);
  // Como no Perfil: a aba fica montada, e reabri-la volta ao topo.
  useEffect(() => {
    if (abaAtiva) rolagem.current?.scrollTo?.({ y: 0, animated: false });
  }, [abaAtiva]);
  const ocupado = dados.isExporting || dados.isResetting || dados.isBackingUp || dados.isImporting;

  return (
    <KeyboardAvoidingView style={styles.tela} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView ref={rolagem} style={styles.tela} contentContainerStyle={styles.conteudo} keyboardShouldPersistTaps="handled">
        <View>
          <Pressable accessibilityRole="button" onPress={onVoltar} style={({ pressed }) => [styles.voltar, pressed ? styles.pressionado : null]}>
            <Chevron cor={c.accentInk} direcao="esquerda" />
            <Text style={styles.voltarTexto}>{t('common.back')}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.titulo}>{t('perfil.config.title')}</Text>
        </View>

        <Aparencia />

        <View style={styles.secao}>
          <Text accessibilityRole="header" style={styles.secaoTitulo}>{t('perfil.config.dados')}</Text>
          <View style={styles.lista}>
            <Linha rotulo={t(dados.isExporting ? 'dashboard.home.exportando' : 'perfil.config.exportarHistorico')} ocupado={ocupado} onPress={() => { void dados.onExportar(); }} />
            <View style={styles.separador} />
            <Linha rotulo={t(dados.isBackingUp ? 'perfil.config.gerando' : 'perfil.config.exportarBackup')} ocupado={ocupado} onPress={() => { void dados.onBackup(); }} />
            <View style={styles.separador} />
            <Linha rotulo={t(dados.isImporting ? 'perfil.config.importando' : 'perfil.config.importarBackup')} ocupado={ocupado} onPress={dados.onImport} />
          </View>
        </View>

        {backupSection}

        <View style={styles.destrutivo}>
          <DangerButton label={t(dados.isResetting ? 'perfil.config.apagando' : 'perfil.config.apagarHistorico')} disabled={ocupado} onPress={() => setConfirmarApagar(true)} />
        </View>

        <ConfirmDialog
          visible={confirmarApagar}
          title={t('perfil.config.apagarHistorico')}
          message={t('dashboard.home.confirmResetMessage')}
          confirmLabel={t('perfil.config.confirmApagarLabel')}
          cancelLabel={t('common.cancel')}
          destructive
          onConfirm={() => {
            setConfirmarApagar(false);
            void dados.onReset();
          }}
          onCancel={() => setConfirmarApagar(false)}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Linha({ rotulo, ocupado, onPress }: { rotulo: string; ocupado: boolean; onPress: () => void }) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={ocupado}
      style={({ pressed }) => [styles.linha, pressed ? styles.pressionado : null, ocupado ? styles.desligada : null]}>
      <Text style={styles.linhaTexto}>{rotulo}</Text>
    </Pressable>
  );
}

function Aparencia() {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const locale = useLocale();
  const { preference, setPreference } = useThemePreference();
  const { setPreference: setIdioma } = useLocalePreference();
  const doSistema = useColorScheme();
  const temaAtual = preference === 'system' ? (doSistema ?? 'light') : preference;
  const idioma = SUPPORTED_LANGUAGES.find(({ code }) => code === locale) ?? SUPPORTED_LANGUAGES[0];
  const [escolhendoIdioma, setEscolhendoIdioma] = useState(false);

  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.secaoTitulo}>{t('perfil.config.aparencia')}</Text>
      <View style={styles.lista}>
        <View style={[styles.linha, styles.linhaComValor]}>
          <Text style={styles.linhaTexto}>{t('perfil.config.tema')}</Text>
          <View accessibilityRole="radiogroup" style={styles.temas}>
            {TEMAS.map(({ valor, icone, rotulo }) => {
              const ativo = temaAtual === valor;
              return (
                <Pressable
                  key={valor}
                  onPress={() => setPreference(valor)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: ativo }}
                  accessibilityLabel={t(rotulo)}
                  style={({ pressed }) => [styles.tema, ativo ? styles.temaAtivo : null, pressed && !ativo ? styles.pressionado : null]}
                >
                  <Ionicons name={icone} size={16} color={ativo ? c.accentText : c.textSecondary} />
                  <Text style={[styles.temaTexto, ativo ? styles.temaTextoAtivo : null]}>{t(rotulo)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.separador} />
        <Pressable
          onPress={() => setEscolhendoIdioma(true)}
          accessibilityRole="button"
          accessibilityLabel={`${t('perfil.config.idioma')}: ${idioma.endonym}`}
          style={({ pressed }) => [styles.linha, styles.linhaComValor, pressed ? styles.pressionado : null]}
        >
          <Text style={styles.linhaTexto}>{t('perfil.config.idioma')}</Text>
          <View style={styles.valor}>
            <Text style={styles.valorTexto}>{idioma.endonym}</Text>
            <Chevron cor={c.textSecondary} />
          </View>
        </Pressable>
      </View>

      <LanguagePickerModal
        visible={escolhendoIdioma}
        activeLocale={locale}
        onSelect={(code) => {
          setIdioma(code);
          setEscolhendoIdioma(false);
        }}
        onClose={() => setEscolhendoIdioma(false)}
      />
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 24 },
    voltar: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, minHeight: 48, paddingLeft: 4, paddingRight: 16 },
    voltarTexto: { color: c.accentInk, fontSize: 15, fontWeight: '700' },
    titulo: { color: c.textPrimary, fontSize: 26, fontWeight: '800' },
    secao: { gap: 10 },
    secaoTitulo: { color: c.textLabel, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    lista: { backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.cardBorder, overflow: 'hidden' },
    separador: { height: 1, marginLeft: 18, backgroundColor: c.cardBorder },
    linha: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 8 },
    // Com a fonte do sistema grande, o valor desce em vez de espremer o rótulo.
    linhaComValor: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    linhaTexto: { color: c.textPrimary, fontSize: 16, fontWeight: '600' },
    valor: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    valorTexto: { color: c.textSecondary, fontSize: 15 },
    temas: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, backgroundColor: c.cardAlt },
    tema: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 12, borderRadius: 12 },
    temaAtivo: { backgroundColor: c.accent },
    temaTexto: { color: c.textSecondary, fontSize: 14, fontWeight: '700' },
    temaTextoAtivo: { color: c.accentText },
    destrutivo: { marginTop: 8, paddingTop: 24, borderTopWidth: 1, borderTopColor: c.cardBorder },
    pressionado: { opacity: c.pressedOpacity },
    desligada: { opacity: 0.4 },
  });
}
