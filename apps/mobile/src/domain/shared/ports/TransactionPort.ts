export interface TransactionPort {
  /**
   * Uma transação por vez: as de origens diferentes esperam a vez. Para aninhar, chame `tx.withTransaction` com o `tx`
   * que o corpo recebe; chamar de novo o banco dentro do corpo esperaria por si mesmo até falhar.
   * O banco do app sempre passa `tx`; ele é opcional aqui porque bancos de teste chamam o corpo sem nada.
   */
  withTransaction<T>(fn: (tx?: TransactionPort) => Promise<T>): Promise<T>;
}
