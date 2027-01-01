import { Ionicons } from '@expo/vector-icons';
import { Storage } from 'expo-sqlite/kv-store';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { mobileDependencies } from '../bootstrap/mobileDependencies';
import { registerGlobalErrorHandler } from '../infrastructure/logging/registerGlobalErrorHandler';
import { EntradaConvite } from '../ui/convites-acompanhamento/EntradaConvite';
import { DashboardFeature } from '../ui/dashboard/DashboardFeature';
import { AvisoExerciciosRenomeados } from '../ui/exercises/components/AvisoExerciciosRenomeados';
import { ExerciseCatalogFeature } from '../ui/exercises/ExerciseCatalogFeature';
import { HistoricoExercicioView } from '../ui/historico/HistoricoExercicioView';
import { PERFIL_FOTO_KEY,PERFIL_NOME_KEY } from '../ui/perfil/hooks/usePerfilController';
import { PerfilFeature } from '../ui/perfil/PerfilFeature';
import { PersonalCard } from '../ui/personal/PersonalCard';
import { useSituacaoDoPersonal } from '../ui/personal/useSituacaoDoPersonal';
import { CicloDaSemanaProvider } from '../ui/plano/CicloDaSemanaProvider';
import { useCicloDosTreinos } from '../ui/plano/useCicloDosTreinos';
import { PrescricoesRecebidas } from '../ui/prescricoes/PrescricoesRecebidas';
import { PerguntaPendenteContext } from '../ui/sessao/perguntaPendente';
import { SessaoFeature } from '../ui/sessao/SessaoFeature';
import { useAparenciaDoSistema } from '../ui/shared/aparenciaDoSistema';
import { AreaSeguraContext } from '../ui/shared/areaSegura';
import { LocaleProvider, useT } from '../ui/shared/i18n';
import { TabActivityContext } from '../ui/shared/tabActivity';
import { ThemeContext, useTheme, useThemeProvider } from '../ui/shared/theme';
import { type RenderEvolucaoExercicio, VerEvolucaoExercicioContext } from '../ui/shared/verEvolucaoExercicio';
import { criarPilhaDeVoltar, VoltarContext } from '../ui/shared/voltar';
import { codigosDaAba } from '../ui/treinos/codigo/codigosDaAba';
import { EntradaLinkTreino, type LinkDeTreino } from '../ui/treinos/codigo/EntradaLinkTreino';
import { EntrarNaContaParaCodigo } from '../ui/treinos/codigo/EntrarNaContaParaCodigo';
import { TreinoFeature } from '../ui/treinos/TreinoFeature';

type ActiveModule = 'sessao' | 'exercicios' | 'treinos' | 'evolucao' | 'perfil';
type TabModule = Exclude<ActiveModule, 'perfil'>;

/** Plano em blocos na aba Treinos; no nível do módulo para ter identidade estável entre renders. */
function useCicloDaAbaTreinos(onSemanaMudou: () => void, abaAtiva: boolean) {
  return useCicloDosTreinos(mobileDependencies.treinos.ciclo, onSemanaMudou, abaAtiva);
}

function codigosDaAbaTreinos() {
  const codigos = mobileDependencies.treinos.codigos;
  return codigos && codigosDaAba({
    ...codigos,
    entrada: (sessaoRecusada) => (
      <EntrarNaContaParaCodigo backup={mobileDependencies.backup} sessaoRecusada={sessaoRecusada} />
    ),
  });
}

const PERFIL_DEPS = {
  peso: mobileDependencies.peso,
  getDashboardStats: mobileDependencies.dashboard.getDashboardStats,
  exportarHistorico: mobileDependencies.dashboard.exportarHistorico,
  exportarBanco: mobileDependencies.dashboard.exportarBanco,
  importarBanco: mobileDependencies.dashboard.importarBanco,
  resetHistorico: mobileDependencies.dashboard.resetHistorico,
  logger: mobileDependencies.logger,
  backup: mobileDependencies.backup,
  medidas: mobileDependencies.medidas,
};

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/** A tela de um exercício, a mesma na aba Evolução e no atalho do treino. */
const renderExercicio: RenderEvolucaoExercicio = (exercicioId, nome, onBack) => (
  <HistoricoExercicioView
    exercicioId={exercicioId}
    nome={nome}
    dependencies={mobileDependencies.exerciseCatalog}
    onBack={onBack}
  />
);

/** Convite aceito: o personal novo aparece sem esperar a próxima conferência. */
function conferirPersonal() {
  void mobileDependencies.backup.situacaoDoPersonal?.atualizar(true);
}

export function MobileApp() {
  const themeValue = useThemeProvider();
  useAparenciaDoSistema(themeValue.preference);
  return (
    <ThemeContext.Provider value={themeValue}>
      <LocaleProvider>
        <SafeAreaProvider>
          <ComAreaSegura>
            <AppContent />
            {mobileDependencies.backup.convites ? (
              <EntradaConvite backup={mobileDependencies.backup} api={mobileDependencies.backup.convites}
                aoVincular={conferirPersonal} />
            ) : null}
          </ComAreaSegura>
        </SafeAreaProvider>
      </LocaleProvider>
    </ThemeContext.Provider>
  );
}

/** Entrega as margens da área segura às janelas que ocupam a tela inteira. */
function ComAreaSegura({ children }: { children: React.ReactNode }) {
  return <AreaSeguraContext.Provider value={useSafeAreaInsets()}>{children}</AreaSeguraContext.Provider>;
}

function AppContent() {
  const [activeModule, setActiveModule] = useState<ActiveModule>('sessao');
  const [displayName, setDisplayName] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [fichaPlanejada, setFichaPlanejada] = useState<{ contaId: string; fichaId: string }>();
  const consumirFichaPlanejada = useCallback(() => setFichaPlanejada(undefined), []);
  const [linkDeTreino, setLinkDeTreino] = useState<LinkDeTreino>();
  const consumirLinkDeTreino = useCallback(() => setLinkDeTreino(undefined), []);
  const codigosDeTreino = useMemo(codigosDaAbaTreinos, []);
  const personal = useSituacaoDoPersonal(mobileDependencies.backup.situacaoDoPersonal, activeModule);
  const lastTabRef = useRef<TabModule>('sessao');
  const insets = useSafeAreaInsets();
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  useEffect(() => registerGlobalErrorHandler(mobileDependencies.logger), []);
  useEffect(() => mobileDependencies.backup.iniciarSyncPrescricoes?.(), []);

  // Adiado: no boot compete com o primeiro render + seeding pela conexão SQLite.
  useEffect(() => {
    const timer = setTimeout(() => { void mobileDependencies.baixarTodasMidias.execute(); }, 3500);
    return () => clearTimeout(timer);
  }, []);

  const activeModuleRef = useRef(activeModule);
  useEffect(() => { activeModuleRef.current = activeModule; }, [activeModule]);
  useEffect(() => {
    mobileDependencies.backup.chat.aoAbrirNotificacao(() => {
      if (activeModuleRef.current !== 'perfil') lastTabRef.current = activeModuleRef.current;
      setActiveModule('perfil');
    });
  }, []);

  // Registrado UMA vez no mount: BackHandler é LIFO, então este handler fica no
  // FUNDO da pilha e subtelas registradas depois têm prioridade. Re-registrar a
  // cada troca de aba o colocava no topo e engolia o back das subtelas.
  // Um nível por vez: painel aberto na aba → aba Sessão → sistema.
  const [pilhaDeVoltar] = useState(criarPilhaDeVoltar);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pilhaDeVoltar.fecharTopo()) return true;
      if (activeModuleRef.current === 'perfil') {
        setActiveModule(lastTabRef.current);
        return true;
      }
      if (activeModuleRef.current !== 'sessao') {
        lastTabRef.current = 'sessao';
        setActiveModule('sessao');
        return true;
      }
      // Em DEV (Expo Go) consumimos o evento para o launcher não aparecer.
      // Em produção deixamos o SO agir: back na aba Sessão minimiza o app —
      // consumir sempre deixava o usuário "preso" sem conseguir minimizar.
      return __DEV__;
    });
    return () => sub.remove();
  }, [pilhaDeVoltar]);

  useEffect(() => {
    void Promise.all([
      Storage.getItem(PERFIL_NOME_KEY),
      Storage.getItem(PERFIL_FOTO_KEY),
    ]).then(([nome, foto]) => {
      if (nome) setDisplayName(nome);
      if (foto) setPhotoUri(foto);
    });
  }, []);

  const handleTabPress = (tab: TabModule) => {
    lastTabRef.current = tab;
    setActiveModule(tab);
  };
  const [sessaoEmAndamento, setSessaoEmAndamento] = useState(false);
  // A aba Sessão fica montada com o que mostrava (sessão cancelada, resumo): quem começa ou cancela
  // uma sessão em outra aba manda reler antes de mostrá-la.
  const relerSessaoRef = useRef<(() => Promise<void>) | null>(null);
  const registrarReleitura = useCallback((reler: (() => Promise<void>) | null) => { relerSessaoRef.current = reler; }, []);
  const perguntaPendenteRef = useRef(false);
  const registrarPerguntaPendente = useCallback((pendente: boolean) => { perguntaPendenteRef.current = pendente; }, []);
  const temPerguntaPendente = useCallback(() => perguntaPendenteRef.current, []);
  const comecarTreino = async (treinoId: string) => {
    await mobileDependencies.sessao.feature.iniciarSessao.execute(treinoId);
    await relerSessaoRef.current?.();
    handleTabPress('sessao');
  };
  const detalheDoTreino = useMemo(() => ({
    ...mobileDependencies.treinos.detail,
    cancelarSessao: async (sessaoId: string) => {
      await mobileDependencies.treinos.detail.cancelarSessao(sessaoId);
      await relerSessaoRef.current?.();
    },
  }), []);
  // Excluir o treino descarta a sessão em andamento dele: a aba Sessão não pode continuar mostrando-a.
  const listaDeTreinos = useMemo(() => ({
    ...mobileDependencies.treinos.list,
    deleteTreino: {
      execute: async (...args: Parameters<typeof mobileDependencies.treinos.list.deleteTreino.execute>) => {
        await mobileDependencies.treinos.list.deleteTreino.execute(...args);
        await relerSessaoRef.current?.();
      },
    },
  }), []);
  // A ficha do personal roda na aba Sessão, como as fichas próprias.
  const sessaoNormalDaFicha = useMemo(() => ({
    ...mobileDependencies.backup.sessaoNormalDaFicha,
    abrir: () => {
      void relerSessaoRef.current?.();
      lastTabRef.current = 'sessao';
      setActiveModule('sessao');
    },
  }), []);

  // Keep-alive: cada aba monta na primeira visita e fica montada (oculta via
  // display:none). Antes, trocar de aba DESMONTAVA a feature — perdia estado
  // (timer de descanso, inputs digitados) e re-executava todas as queries de
  // mount ao voltar.
  const [mountedModules, setMountedModules] = useState<Set<ActiveModule>>(() => new Set(['sessao']));
  useEffect(() => {
    setMountedModules((prev) => (prev.has(activeModule) ? prev : new Set(prev).add(activeModule)));
  }, [activeModule]);

  const tabPage = (mod: ActiveModule, element: React.ReactNode) =>
    mountedModules.has(mod) ? (
      <View style={[styles.tabPage, activeModule !== mod ? styles.tabPageHidden : null]}>
        <TabActivityContext.Provider value={activeModule === mod}>{element}</TabActivityContext.Provider>
      </View>
    ) : null;

  const abrirLinkDeTreino = useCallback((link: LinkDeTreino) => {
    lastTabRef.current = 'treinos';
    setActiveModule('treinos');
    setLinkDeTreino(link);
  }, []);

  const handleProfilePress = () => {
    if (activeModule === 'perfil') {
      setActiveModule(lastTabRef.current);
    } else {
      setActiveModule('perfil');
    }
  };

  const [abrirPesoSinal, setAbrirPesoSinal] = useState(0);
  const profileOpen = activeModule === 'perfil';
  const initials = getInitials(displayName);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {codigosDeTreino ? <EntradaLinkTreino onLink={abrirLinkDeTreino} /> : null}

      {/* ── Top bar ── */}
      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
        <View style={styles.greetingBlock}>
          <Text style={styles.greetingLabel}>{t('shell.greeting')}{displayName ? ',' : ''}</Text>
          {displayName ? (
            <Text style={styles.greetingName} numberOfLines={1}>{displayName}</Text>
          ) : null}
        </View>

        <Pressable
          onPress={handleProfilePress}
          style={({ pressed }) => [
            styles.profileButton,
            profileOpen ? styles.profileButtonActive : null,
            pressed ? styles.profileButtonPressed : null,
          ]}
          accessibilityLabel={t('shell.profileLabel')}
          accessibilityRole="button"
        >
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.profilePhoto} />
          ) : initials ? (
            <Text style={[styles.profileInitials, profileOpen ? styles.profileInitialsActive : null]}>
              {initials}
            </Text>
          ) : (
            <Ionicons name="person" size={18} color={profileOpen ? c.accentText : c.tabText} />
          )}
        </Pressable>
      </View>

      {/* ── Content ── */}
      <VoltarContext.Provider value={pilhaDeVoltar}>
      <View style={styles.container}>
        <AvisoExerciciosRenomeados avisos={mobileDependencies.exerciseCatalog.avisosRenomeacao} logger={mobileDependencies.logger} modulo={activeModule} />
        {tabPage('sessao', (
          <VerEvolucaoExercicioContext.Provider value={renderExercicio}>
            <CicloDaSemanaProvider deps={mobileDependencies.treinos.ciclo}>
              <SessaoFeature
                dependencies={mobileDependencies.sessao}
                onGoToTreinos={() => handleTabPress('treinos')}
                onSessaoAtivaMudou={setSessaoEmAndamento}
                onPerguntaPendenteMudou={registrarPerguntaPendente}
                registrarReleitura={registrarReleitura}
                cartaoDoPersonal={(mostrarSessaoIniciada) => (
                  <PersonalCard personais={personal.ativos} chat={mobileDependencies.backup.chat} fichas={mobileDependencies.backup.prescricoesRecebidas}
                    sessaoNormal={{ ...mobileDependencies.backup.sessaoNormalDaFicha, abrir: mostrarSessaoIniciada }} />
                )}
              />
            </CicloDaSemanaProvider>
          </VerEvolucaoExercicioContext.Provider>
        ))}
        {tabPage('treinos', (
          <PerguntaPendenteContext.Provider value={temPerguntaPendente}>
          <TreinoFeature
            dependencies={{
              list: listaDeTreinos,
              detail: detalheDoTreino,
              plano: mobileDependencies.treinos.plano,
            }}
            useCiclo={useCicloDaAbaTreinos}
            codigos={codigosDeTreino}
            linkDeTreino={linkDeTreino}
            consumirLinkDeTreino={consumirLinkDeTreino}
            onGoToSessao={() => handleTabPress('sessao')}
            onComecarTreino={comecarTreino}
            onAbrirFichaPlanejada={(fichaId) => {
              const contaId = mobileDependencies.backup.session.accountId;
              if (contaId) setFichaPlanejada({ contaId, fichaId });
            }}
            fichasRecebidas={mobileDependencies.backup.prescricoesRecebidas ? (
              <PrescricoesRecebidas api={mobileDependencies.backup.prescricoesRecebidas} conta={mobileDependencies.backup.session}
                sessaoNormal={sessaoNormalDaFicha} visivel={personal.temOuTeve}
                propostas={mobileDependencies.backup.propostasPlano} planos={mobileDependencies.backup.planosPrescritos} abertura={fichaPlanejada} consumirAbertura={consumirFichaPlanejada} />
            ) : null}
          />
          </PerguntaPendenteContext.Provider>
        ))}
        {tabPage('exercicios', (
          <ExerciseCatalogFeature dependencies={mobileDependencies.exerciseCatalog} />
        ))}
        {tabPage('evolucao', (
          <DashboardFeature
            dependencies={mobileDependencies.dashboard}
            onGoToSessao={() => handleTabPress('sessao')}
            peso={mobileDependencies.peso}
            onAbrirPeso={() => { setAbrirPesoSinal((n) => n + 1); setActiveModule('perfil'); }}
            renderExercicio={renderExercicio}
          />
        ))}
        {tabPage('perfil', (
          <PerfilFeature
            dependencies={PERFIL_DEPS}
            onNameChange={setDisplayName}
            onPhotoChange={setPhotoUri}
            abrirPesoSinal={abrirPesoSinal}
          />
        ))}
      </View>
      </VoltarContext.Provider>

      {/* ── Bottom tab bar ── */}
      <View style={[styles.tabBar, { paddingBottom: insets.bottom + 4 }]}>
        <TabButton label={t('tabs.sessao')}     icon="barbell"   active={activeModule === 'sessao'}     onPress={() => handleTabPress('sessao')}
          emAndamento={sessaoEmAndamento ? t('tabs.sessaoEmAndamento') : undefined} />
        <TabButton label={t('tabs.treinos')}    icon="clipboard" active={activeModule === 'treinos'}    onPress={() => handleTabPress('treinos')} />
        <TabButton label={t('tabs.exercicios')} icon="fitness"   active={activeModule === 'exercicios'} onPress={() => handleTabPress('exercicios')} />
        <TabButton label={t('tabs.evolucao')}   icon="stats-chart" active={activeModule === 'evolucao'} onPress={() => handleTabPress('evolucao')} />
      </View>
    </View>
  );
}

// ─── Tab button ───────────────────────────────────────────────────────────────

interface TabButtonProps {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
  /** O que está em andamento nesta aba: vira um ponto no ícone, visto das outras abas, e entra no nome lido. */
  emAndamento?: string;
}

function TabButton({ label, icon, active, onPress, emAndamento }: TabButtonProps) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const color = active ? c.tabTextActive : c.tabText;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={emAndamento ? `${label}, ${emAndamento}` : label}
      android_ripple={{ color: 'rgba(255,255,255,0.12)', borderless: false }}
      style={[
        styles.tabButton,
        active ? { backgroundColor: c.tabActive } : null,
      ]}
    >
      <View>
        <Ionicons name={active ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)} size={22} color={color} />
        {emAndamento && !active ? <View testID="aba-em-andamento" style={styles.tabEmAndamento} /> : null}
      </View>
      <Text style={[styles.tabLabel, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.tabBar },

    topBar: {
      backgroundColor: c.tabBar,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingBottom: 14,
    },
    greetingBlock: { flex: 1, gap: 1 },
    greetingLabel: {
      color: c.tabText,
      fontSize: 12,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    greetingName: {
      color: c.tabBarText,
      fontSize: 22,
      fontWeight: '800',
      letterSpacing: -0.3,
    },

    profileButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(255,255,255,0.12)',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: 'transparent',
      overflow: 'hidden',
      marginLeft: 12,
    },
    profileButtonActive: {
      backgroundColor: c.accent,
      borderColor: c.tabBarText,
    },
    profileButtonPressed: { opacity: 0.65 },
    profilePhoto: { width: 44, height: 44 },
    profileInitials: { color: c.tabText, fontSize: 16, fontWeight: '800' },
    profileInitialsActive: { color: c.accentText },

    container: { flex: 1, backgroundColor: c.background },
    tabPage: { flex: 1 },
    tabPageHidden: { display: 'none' },

    tabBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.tabBar,
      paddingHorizontal: 12,
      paddingTop: 6,
      gap: 2,
    },
    badgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
    tabLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
    tabEmAndamento: {
      position: 'absolute', top: -3, right: -7, width: 12, height: 12, borderRadius: 6,
      backgroundColor: c.accent, borderWidth: 2, borderColor: c.tabBar,
    },
    tabButton: { flex: 1, paddingVertical: 8, borderRadius: 14, alignItems: 'center', gap: 3 },
  });
}
