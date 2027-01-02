import type { ReactNode } from 'react';

/**
 * O que a aba Treinos precisa saber do plano em blocos (periodização). Fica
 * num arquivo só de tipos para a aba não depender das telas do plano: quem
 * monta o app injeta o hook que devolve isto.
 */
export interface CicloDaAba {
  /** "Semana 2 de 4 · Acumulação"; `null` para quem treina sem periodizar. */
  resumo: string | null;
  editorAberto: boolean;
  abrirEditor: () => void;
  fecharEditor: () => void;
  /** A tela do editor, com os treinos que podem entrar na semana. */
  renderEditor: (treinos: { id: string; name: string; arquivado?: boolean }[]) => ReactNode;
}

export type UsoDoCiclo = (onSemanaMudou: () => void, abaAtiva: boolean) => CicloDaAba | null;

/** Padrão quando ninguém injeta o ciclo: a aba fica só com o Plano da Semana. */
export const semCiclo: UsoDoCiclo = () => null;
