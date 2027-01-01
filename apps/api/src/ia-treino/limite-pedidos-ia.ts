/**
 * Pedidos à IA por conta e por rota, na janela de um minuto. Pergunta e falha devolvem o Crédito de
 * IA, mas a chamada ao provedor é paga: a cota sozinha não limita esse gasto.
 */
export const LIMITE_PEDIDOS_IA_POR_MINUTO = 10;
export const THROTTLE_PEDIDOS_IA = { default: { limit: LIMITE_PEDIDOS_IA_POR_MINUTO, ttl: 60_000 } };
