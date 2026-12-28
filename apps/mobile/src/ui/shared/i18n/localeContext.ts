import { createContext, useContext } from 'react';

import type { AppLocale, LocalePreference } from './core';

export interface LocaleContextValue {
  locale: AppLocale;
  preference: LocalePreference;
  setPreference: (p: LocalePreference) => void;
}

export const LocaleContext = createContext<LocaleContextValue>({ locale: 'pt-BR', preference: 'system', setPreference: () => {} });

export function useLocale(): AppLocale { return useContext(LocaleContext).locale; }
