import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

interface EstadoPrescricao {
  id: string;
  arquivada: boolean;
  retiradaEm: Date | null;
}

export async function bloquearFichaDoAluno(tx: Prisma.TransactionClient, alunoId: string, prescricaoId: string) {
  const [ficha] = await tx.$queryRaw<EstadoPrescricao[]>`
    SELECT p.id, p.arquivada, p.retirada_em AS "retiradaEm"
    FROM prescricoes p JOIN vinculos_acompanhamento v ON p.vinculo_id = v.id
    WHERE p.id = ${prescricaoId} AND v.aluno_id = ${alunoId} FOR NO KEY UPDATE OF p`;
  if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
  return ficha;
}

export async function bloquearFichaDoVinculo(tx: Prisma.TransactionClient, prescricaoId: string, vinculoId: string) {
  const [ficha] = await tx.$queryRaw<EstadoPrescricao[]>`
    SELECT id, arquivada, retirada_em AS "retiradaEm" FROM prescricoes
    WHERE id = ${prescricaoId} AND vinculo_id = ${vinculoId} FOR NO KEY UPDATE`;
  if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
  return ficha;
}
