import type { TransactionPort } from '../../domain/shared/ports/TransactionPort';

/**
 * Roda `fn` numa transação, quando há banco. As checagens ficam dentro de `fn` com a gravação: a transação espera a
 * vez, e o que foi conferido antes da espera pode já não valer.
 */
export function naTransacao<T>(database: TransactionPort | undefined, fn: () => Promise<T>): Promise<T> {
  return database ? database.withTransaction(fn) : fn();
}
