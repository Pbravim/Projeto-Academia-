import { createContext, type ReactNode } from 'react';

/**
 * Como abrir a tela de evolução de um exercício a partir de qualquer lugar do
 * app. Quem monta o app fornece; sem provedor, o atalho simplesmente não aparece.
 */
export type RenderEvolucaoExercicio = (exercicioId: string, nome: string, onBack: () => void) => ReactNode;

export const VerEvolucaoExercicioContext = createContext<RenderEvolucaoExercicio | null>(null);
