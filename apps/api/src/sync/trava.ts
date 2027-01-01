import type { ApplyCtx } from './appliers/types';

/**
 * Dois aparelhos da mesma conta gravam uma tabela um de cada vez. Chame ANTES de ler o relógio das
 * linhas guardadas: sem isto, uma edição mais nova confirmada entre a leitura e a gravação seria
 * desfeita (#268). A trava é por conta e tabela, e não por linha, para valer também para a linha que
 * ainda não existe. O sync percorre as tabelas sempre na mesma ordem, então não há impasse; ela cai no
 * fim da transação. Só o Prisma falso de testes antigos não tem `$queryRaw`.
 */
export async function travarTabela({ tx, userId }: ApplyCtx, tabela: string): Promise<void> {
  if (typeof tx.$queryRaw !== 'function') return;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`sync:${tabela}`}), hashtext(${userId})) IS NULL AS locked`;
}
