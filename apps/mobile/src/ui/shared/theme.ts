import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { databaseClient } from '../../bootstrap/databaseClient';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface Colors {
  // Surfaces
  background: string;
  card: string;
  cardAlt: string;
  cardBorder: string;
  // Overlay (modal backdrop scrim — mesmo valor em ambos os temas)
  overlay: string;
  // Hero card (dark green header)
  hero: string;
  heroText: string;
  heroSubtext: string;
  heroDescription: string;
  // Text
  textPrimary: string;
  textSecondary: string;
  textMeta: string;
  textLabel: string;
  // Accent
  accent: string;
  accentText: string;
  accentLight: string;
  // Accent como tinta de texto pequeno sobre superfícies claras (Refs #57)
  accentInk: string;
  // Bolha da própria pessoa na conversa: o destaque em área grande, com texto escuro por cima.
  bolhaPropria: string;
  bolhaPropriaTexto: string;
  // Status
  error: string;
  /** Texto e marca sobre um fundo `error`. */
  errorText: string;
  errorBg: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  warningBorder: string;
  // Inputs
  inputBg: string;
  inputBorder: string;
  inputText: string;
  inputPlaceholder: string;
  // Tab bar
  tabBar: string;
  tabActive: string;
  tabText: string;
  // Tinta do texto/ícone da aba ativa — só usar sobre `tabActive` (#140).
  tabTextActive: string;
  // Texto direto sobre `tabBar` (saudação do topo, borda do botão de perfil).
  tabBarText: string;
  // Opacidade do estado pressed de Pressable (mesmo valor nos dois temas)
  pressedOpacity: number;
}

// ── Energetic / athletic palette ──
// Warm charcoal (stone/espresso) hero + vivid energy-orange accent on
// warm neutral surfaces. Green appears only as a small success signal,
// never as surface or ambient tint.
export const light: Colors = {
  background: '#f4f2f0',
  card: '#ffffff',
  cardAlt: '#edeae7',
  cardBorder: '#e0dcd8',
  overlay: 'rgba(0,0,0,0.55)',
  hero: '#221e1a',
  heroText: '#f8f6f4',
  heroSubtext: '#fb923c',
  heroDescription: '#c4bcb4',
  textPrimary: '#1e1b18',
  textSecondary: '#6b6560',
  textMeta: '#453f3a',
  textLabel: '#3a3530',
  accent: '#f97316',
  // Tinta escura (a mesma do dark): 6,72:1 sobre `accent`. Branco dava só
  // 2,80:1, abaixo de AA (#67). Só usar sobre `accent`.
  accentText: '#1a0f05',
  accentLight: '#ffe6d2',
  // ≥4.5:1 sobre background/card/cardAlt/accentLight (WCAG AA texto pequeno) —
  // `accent` dá só ~2,3–2,8:1 nessas superfícies claras (#57).
  accentInk: '#a8420a',
  bolhaPropria: '#f97316',
  bolhaPropriaTexto: '#1a0f05',
  error: '#dc2626',
  errorText: '#ffffff',
  errorBg: '#fde7e5',
  success: '#16a34a',
  successBg: '#dcfce7',
  warning: '#d97706',
  warningBg: '#fef0d9',
  warningBorder: '#f59e0b',
  inputBg: '#ffffff',
  inputBorder: '#dad5d0',
  inputText: '#1e1b18',
  // ≥4.5:1 sobre inputBg, card, cardAlt e background — #948d86 dava 3,3:1 (#273 B9).
  inputPlaceholder: '#6f6862',
  tabBar: '#221e1a',
  tabActive: '#f97316',
  tabText: '#95908a',
  // Mesma tinta escura de `accentText`: 6,72:1 sobre `tabActive`. Branco dava
  // só 2,80:1, abaixo de AA (#140).
  tabTextActive: '#1a0f05',
  tabBarText: '#ffffff',
  pressedOpacity: 0.7,
};

// Dark surfaces are warm charcoal (stone, no blue cast). Orange is the
// single brand accent; green is reserved for success states.
export const dark: Colors = {
  background: '#121110',
  card: '#1c1a18',
  cardAlt: '#242220',
  cardBorder: '#312e2b',
  overlay: 'rgba(0,0,0,0.55)',
  hero: '#282420',
  heroText: '#f5f3f1',
  heroSubtext: '#fb923c',
  heroDescription: '#b3aaa2',
  textPrimary: '#edecea',
  textSecondary: '#a19a94',
  // ≥4.5:1 sobre cardAlt (WCAG AA texto pequeno) — #867f79 dava ~4.0:1 (P3 a11y).
  textMeta: '#9a938c',
  textLabel: '#aea69f',
  accent: '#fb8b3c',
  accentText: '#1a0f05',
  accentLight: '#2a1c0d',
  // Dark neutro preservado: igual a `accent`, nada muda visualmente (#57).
  accentInk: '#fb8b3c',
  // Um passo mais calmo que `accent`: 26% menos luminância, para não ofuscar em
  // conversa longa no escuro. 6,14:1 com o texto e 6,15:1 contra o fundo.
  bolhaPropria: '#d97b3a',
  bolhaPropriaTexto: '#1a0f05',
  error: '#f0635a',
  // Branco dava só 3,16:1 sobre este vermelho claro (#273 B9).
  errorText: '#1a0f05',
  errorBg: '#3a1714',
  success: '#4ade80',
  successBg: '#132b1e',
  warning: '#f0a93c',
  warningBg: '#2a2010',
  warningBorder: '#c4881f',
  inputBg: '#1c1a18',
  inputBorder: '#312e2b',
  inputText: '#edecea',
  // ≥4.5:1 sobre inputBg — #757069 dava ~3.5:1 (P3 a11y).
  inputPlaceholder: '#8d8780',
  tabBar: '#0d0c0b',
  tabActive: '#fb8b3c',
  tabText: '#8a8580',
  // 7,95:1 sobre `tabActive`; branco dava só 2,37:1 (#140).
  tabTextActive: '#1a0f05',
  tabBarText: '#ffffff',
  pressedOpacity: 0.7,
};

const SETTING_KEY = 'theme_preference';

interface ThemeContextValue {
  colors: Colors;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue>({
  colors: light,
  preference: 'system',
  setPreference: () => {},
});

export function useThemeProvider() {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  // Load saved preference from SQLite on mount
  useEffect(() => {
    void databaseClient.getSetting(SETTING_KEY).then((saved) => {
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        setPreferenceState(saved);
      }
    });
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    void databaseClient.setSetting(SETTING_KEY, p);
  }, []);

  const resolved = preference === 'system' ? system : preference;
  const colors = resolved === 'dark' ? dark : light;

  return useMemo(() => ({ colors, preference, setPreference }), [colors, preference, setPreference]);
}

export function useTheme(): Colors {
  return useContext(ThemeContext).colors;
}

export function useThemePreference() {
  const { preference, setPreference } = useContext(ThemeContext);
  return { preference, setPreference };
}
