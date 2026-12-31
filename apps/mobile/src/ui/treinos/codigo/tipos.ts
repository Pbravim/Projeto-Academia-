import type { ReactNode } from 'react';

import type { CodigosTreino } from '../../../application/treinos/CodigosTreino';

/** O que as telas precisam para compartilhar treino por código. */
export interface CodigosTreinoDaTela {
  codigos: Pick<CodigosTreino, 'gerar' | 'listar' | 'cancelar' | 'buscar'>;
  contaAtual: () => string | null;
  aoMudarConta: (ouvinte: () => void) => () => void;
  /** O acesso à conta que o app já tem, para quem está sem conta. */
  entrada?: ReactNode;
}

/** O que a aba Treinos desenha; ela não conhece conta nem servidor. */
export interface CodigosTreinoDaAba {
  campo: (onDocumento: (conteudo: string) => unknown, codigoInicial?: string) => ReactNode;
  compartilhar: (treinoId: string) => ReactNode;
}
