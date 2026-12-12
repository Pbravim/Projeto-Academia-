import type { PapelNoVinculo } from '@academia/contracts';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';

export interface ParDoVinculo {
  personalId: string;
  alunoId: string;
}

export function participanteDoVinculo(contaId: string, papel: PapelNoVinculo) {
  return papel === 'aluno' ? { alunoId: contaId } : { personalId: contaId };
}

export async function bloquearParDoVinculo(tx: Prisma.TransactionClient, { personalId, alunoId }: ParDoVinculo) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${personalId}), hashtext(${alunoId}))`;
}

@Injectable()
export class VinculoAcompanhamentoPolicy {
  constructor(private readonly piloto: PilotoProfissionalService) {}

  // Execute o gate e a operação do recurso na mesma transação ReadCommitted.
  async exigirAcompanhamentoDoPersonal(
    tx: Prisma.TransactionClient,
    personalId: string,
    vinculoId: string,
    operacao: 'consulta' | 'atendimento',
  ): Promise<ParDoVinculo> {
    if (operacao === 'consulta') await this.piloto.exigirAcesso(personalId, tx);
    else await this.piloto.exigirAtendimento(personalId, tx);

    const [vinculo] = await tx.$queryRaw<ParDoVinculo[]>`
      SELECT personal_id AS "personalId", aluno_id AS "alunoId"
      FROM vinculos_acompanhamento
      WHERE id = ${vinculoId} AND personal_id = ${personalId} AND encerrado_em IS NULL
      FOR SHARE`;
    if (!vinculo) throw new NotFoundException('Vínculo ativo não encontrado.');
    return vinculo;
  }
}
