import type { EventoCobranca } from './projecao-assinatura';
import type { EventoBlocoAdicional } from './projecao-blocos-adicionais';

export const PROVEDOR_COBRANCA = Symbol('PROVEDOR_COBRANCA');

/**
 * Porta do provedor de cobrança (loja ou checkout). O servidor é a fonte da verdade da
 * Assinatura profissional e só muda de estado por eventos que chegam por aqui. O adaptador
 * real (ainda não escolhido — #105) implementa esta interface e entrega os eventos recebidos
 * por notificação a `AssinaturaProfissionalService.processarEventos`.
 */
export interface ProvedorCobranca {
  /**
   * Reconsulta o provedor e devolve todos os eventos que ele conhece da conta.
   *
   * Contrato do adaptador:
   * - `ocorridoEm` é o instante ORIGINAL do fato no provedor (a compra, a renovação, o
   *   cancelamento), nunca o instante da consulta. Uma restauração devolvida com
   *   `ocorridoEm = agora` apagaria um cancelamento ou uma expiração posteriores à compra.
   * - `eventoId` é estável: o mesmo fato volta sempre com o mesmo identificador, e um
   *   identificador pertence a uma única conta.
   * - eventos que concedem acesso trazem `vigenciaInicio` e `vigenciaFim`.
   * - `vigenciaInicio` é o início do período PAGO, não o instante da cobrança nem o da consulta:
   *   uma renovação cobrada antes do vencimento traz o início do período seguinte (no futuro), e
   *   a RENOVACAO e a RESTAURACAO do mesmo período trazem o MESMO `vigenciaInicio`. A Cota
   *   profissional de IA (#134) identifica o período por esse valor: se ele variar dentro de um
   *   mesmo período, a cota é concedida de novo.
   */
  consultarEventos(userId: string): Promise<EventoCobranca[]>;

  /**
   * Reconsulta os eventos dos blocos adicionais de vagas da conta, sob o mesmo contrato de
   * `consultarEventos`; `blocoId` é estável e um bloco pertence a uma única conta. Opcional: o
   * adaptador de um canal que não vende adicionais não o implementa.
   */
  consultarEventosDeBlocos?(userId: string): Promise<EventoBlocoAdicional[]>;
}
