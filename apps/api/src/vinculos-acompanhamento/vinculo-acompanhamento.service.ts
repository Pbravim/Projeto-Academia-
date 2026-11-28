import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { bloquearParDoVinculo, participanteDoVinculo } from './vinculo-acompanhamento.policy';

const nomes = {
  aluno: { select: { name: true } },
  personal: { select: { name: true, cadastroProfissional: { select: { nome: true } } } },
} as const;

type Vinculo = Prisma.VinculoAcompanhamentoGetPayload<{ include: typeof nomes }>;

function nomePersonal(vinculo: Vinculo) {
  return vinculo.personal.cadastroProfissional?.nome ?? vinculo.personal.name;
}

function registro(vinculo: Vinculo, papel: PapelNoVinculo): RegistroVinculoAcompanhamento {
  const encerrado = Boolean(vinculo.encerradoEm);
  const nomeAluno = encerrado ? vinculo.nomeAlunoAoEncerrar : vinculo.aluno.name;
  const nomeDoPersonal = encerrado ? vinculo.nomePersonalAoEncerrar : nomePersonal(vinculo);
  const autor = vinculo.encerradoPorId;

  return {
    id: vinculo.id,
    papel,
    nome: papel === 'personal' ? nomeAluno : nomeDoPersonal,
    estado: encerrado ? 'encerrado' : 'ativo',
    iniciadoEm: vinculo.iniciadoEm.toISOString(),
    encerradoEm: vinculo.encerradoEm?.toISOString() ?? null,
    encerradoPor: autor === null ? null : autor === vinculo.personalId ? 'personal' : 'aluno',
  };
}

@Injectable()
export class VinculoAcompanhamentoService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(contaId: string, papel: PapelNoVinculo): Promise<RegistroVinculoAcompanhamento[]> {
    const vinculos = await this.prisma.vinculoAcompanhamento.findMany({
      where: participanteDoVinculo(contaId, papel),
      orderBy: [{ encerradoEm: { sort: 'desc', nulls: 'first' } }, { iniciadoEm: 'desc' }, { id: 'asc' }],
      include: nomes,
    });
    return vinculos.map((vinculo) => registro(vinculo, papel));
  }

  encerrar(contaId: string, papel: PapelNoVinculo, id: string): Promise<RegistroVinculoAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      const where = { id, ...participanteDoVinculo(contaId, papel) };
      const par = await tx.vinculoAcompanhamento.findUnique({
        where, select: { personalId: true, alunoId: true },
      });
      if (!par) throw new NotFoundException('Vínculo não encontrado.');
      await bloquearParDoVinculo(tx, par);
      await tx.$queryRaw`SELECT id FROM vinculos_acompanhamento WHERE id = ${id} FOR NO KEY UPDATE`;
      const vinculo = await tx.vinculoAcompanhamento.findUnique({ where, include: nomes });
      if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      if (vinculo.encerradoEm) return registro(vinculo, papel);
      await tx.$executeRaw`
        UPDATE vinculos_acompanhamento
        SET encerrado_em = clock_timestamp(), encerrado_por_id = ${contaId},
            nome_personal_ao_encerrar = ${nomePersonal(vinculo)}, nome_aluno_ao_encerrar = ${vinculo.aluno.name}
        WHERE id = ${id}`;
      const encerrado = await tx.vinculoAcompanhamento.findUniqueOrThrow({ where, include: nomes });
      return registro(encerrado, papel);
    }, { isolationLevel: 'ReadCommitted' });
  }
}
