import type { EventoCobranca } from './projecao-assinatura';

export const PROVEDOR_COBRANCA = Symbol('PROVEDOR_COBRANCA');

/**
 * Porta do provedor de cobrança (loja ou checkout). O servidor é a fonte da verdade da
 * Assinatura profissional e só muda de estado por eventos que chegam por aqui. O adaptador
 * real (ainda não escolhido — #105) implementa esta interface e entrega os eventos recebidos
 * por notificação a `AssinaturaProfissionalService.processarEventos`.
 */
export interface ProvedorCobranca {
  /** Reconsulta o provedor e devolve todos os eventos que ele conhece da conta. */
  consultarEventos(userId: string): Promise<EventoCobranca[]>;
}
