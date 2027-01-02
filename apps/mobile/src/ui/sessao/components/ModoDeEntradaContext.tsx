import { createContext } from 'react';

/** Como carga e repetições são informadas: campo com − e + ou o seletor rolante. */
export type ModoDeEntrada = 'passos' | 'seletor';

/** Sem provedor vale o seletor rolante. */
export const ModoDeEntradaContext = createContext<ModoDeEntrada>('seletor');
