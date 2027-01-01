/** Outra transação não terminou a tempo. Nada foi gravado: tentar de novo é seguro. */
export class EsperaDaTransacaoEsgotadaError extends Error {
  constructor() {
    super('database.transaction_wait_timeout');
    this.name = 'EsperaDaTransacaoEsgotadaError';
  }
}
