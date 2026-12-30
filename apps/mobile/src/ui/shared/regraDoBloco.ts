import { createContext } from 'react';

import type { RegraProgressao } from '../../domain/plano/entities/Plano';

/**
 * Regra de progressão do bloco em que o aluno está hoje. `null` sem provedor,
 * para quem treina sem periodizar e fora do período do ciclo (antes de começar
 * ou depois de acabar): nesses casos nada é sugerido.
 */
export const RegraDoBlocoContext = createContext<RegraProgressao | null>(null);
