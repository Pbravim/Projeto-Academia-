import { createHash } from 'node:crypto';

import type { ConfiguracaoRetornoSessoes, ResumoRetornoSessoes } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

type Leitor = Pick<Prisma.TransactionClient, 'sessaoPrescrita'>;

/** Sessões concluídas das fichas de vínculos já encerrados do mesmo par personal/aluno. */
function elegiveis(personalId: string, alunoId: string): Prisma.SessaoPrescritaWhereInput {
  return {
    concluidaEm: { not: null },
    ficha: { prescricao: { vinculo: { personalId, alunoId, encerradoEm: { not: null } } } },
  };
}

export async function sessoesAnterioresElegiveis(db: Leitor, personalId: string, alunoId: string) {
  const sessoes = await db.sessaoPrescrita.findMany({
    where: elegiveis(personalId, alunoId), orderBy: { id: 'asc' }, select: { id: true, concluidaEm: true },
  });
  return sessoes.map(({ id, concluidaEm }) => ({ id, concluidaEm: concluidaEm! }));
}

/** Impressão determinística do conjunto exibido ao aluno, presa ao convite e à conta. */
export function impressaoRetorno(conviteId: string, alunoId: string, ids: readonly string[]): string {
  return createHash('sha256').update(`${conviteId}\n${alunoId}\n${[...ids].sort().join(',')}`).digest('hex');
}

export function resumoRetorno(
  conviteId: string, alunoId: string, sessoes: { id: string; concluidaEm: Date }[],
): ResumoRetornoSessoes | undefined {
  if (!sessoes.length) return undefined;
  const instantes = sessoes.map(({ concluidaEm }) => concluidaEm.getTime());
  return {
    quantidade: sessoes.length,
    primeiraConcluidaEm: new Date(Math.min(...instantes)).toISOString(),
    ultimaConcluidaEm: new Date(Math.max(...instantes)).toISOString(),
    impressao: impressaoRetorno(conviteId, alunoId, sessoes.map(({ id }) => id)),
  };
}

/**
 * Materializa a concessão de retorno do vínculo recém-criado, no mesmo commit da ativação.
 * Reconfere a elegibilidade das sessões congeladas: nada fora do par e dos vínculos encerrados entra.
 */
export async function concederRetorno(
  tx: Prisma.TransactionClient,
  par: { personalId: string; alunoId: string; vinculoId: string },
  ids: readonly string[],
  agora: Date,
): Promise<void> {
  if (!ids.length) return;
  const validas = await tx.sessaoPrescrita.findMany({
    where: { ...elegiveis(par.personalId, par.alunoId), id: { in: [...ids] } }, select: { id: true },
  });
  if (!validas.length) return;
  await tx.retornoSessoes.create({ data: {
    vinculoId: par.vinculoId, concedidoEm: agora,
    sessoes: { createMany: { data: validas.map(({ id }) => ({ sessaoId: id })) } },
  } });
}

export const selecaoRetorno = {
  id: true, concedidoEm: true, revogadoEm: true, _count: { select: { sessoes: true } },
} satisfies Prisma.RetornoSessoesSelect;

export function configuracaoRetorno(
  retorno: Prisma.RetornoSessoesGetPayload<{ select: typeof selecaoRetorno }>,
): ConfiguracaoRetornoSessoes {
  return {
    quantidade: retorno._count.sessoes,
    concedidoEm: retorno.concedidoEm.toISOString(),
    revogadoEm: retorno.revogadoEm?.toISOString() ?? null,
  };
}
