import { createContext } from 'react';

/**
 * Em que ponto do plano em blocos o aluno está hoje, já em texto pronto para a
 * tela. Quem monta o app fornece; sem provedor (ou para quem treina sem
 * periodizar) é `null` e nada sobre o ciclo aparece.
 */
export interface CicloDaSemana {
  /** "Semana 2 de 4". */
  titulo: string;
  /** Nome do bloco: "Acumulação". */
  bloco: string;
  /** "Hipertrofia · Dupla progressão". */
  detalhe: string;
  /** "Semana 2 de 4 · Acumulação", para caber numa linha. */
  linha: string;
  /** Fração do ciclo já percorrida (0 a 1); `null` em ciclo sem fim, não iniciado ou encerrado. */
  progresso: number | null;
  /** "Semana 6 de 12 do ciclo"; `null` quando não há total. */
  rodape: string | null;
}

export const CicloDaSemanaContext = createContext<CicloDaSemana | null>(null);
