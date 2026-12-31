import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { bloquearParDoVinculo, participanteDoVinculo } from './vinculo-acompanhamento.policy';

const nomes = {
  aluno: { select: { name: true } },
  personal: { select: { name: true, cadastroProfissional: { select: { nome: true } } } },
  emConsulta: { select: { vinculoId: true } },
} as const;

type Vinculo = Prisma.VinculoAcompanhamentoGetPayload<{ include: typeof nomes }>;

function nomePersonal(vinculo: Vinculo) {
  return vinculo.personal.cadastroProfissional?.nome ?? vinculo.personal.name;
}

function emConsultaPorReducao(vinculo: Partial<Pick<Vinculo, 'emConsulta'>>): boolean {
  return Boolean(vinculo.emConsulta?.length);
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
    // Só o personal fica sabendo: o motivo vem da conta dele (redução do limite de alunos ativos, #111).
    ...(papel === 'personal' && !encerrado && emConsultaPorReducao(vinculo) ? { emConsulta: true as const } : {}),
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

  async personalIdDoVinculo(contaId: string, papel: PapelNoVinculo, id: string): Promise<string | null> {
    const vinculo = await this.prisma.vinculoAcompanhamento.findFirst({
      where: { id, ...participanteDoVinculo(contaId, papel) }, select: { personalId: true },
    });
    return vinculo?.personalId ?? null;
  }

  encerrar(contaId: string, papel: PapelNoVinculo, id: string): Promise<RegistroVinculoAcompanhamento> {
    return this.encerrarComTransicao(contaId, papel, id).then(({ registro: resultado }) => resultado);
  }

  async encerrarComTransicao(
    contaId: string, papel: PapelNoVinculo, id: string,
  ): Promise<{ registro: RegistroVinculoAcompanhamento; personalId: string; transicao: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const where = { id, ...participanteDoVinculo(contaId, papel) };
      const par = await tx.vinculoAcompanhamento.findUnique({
        where, select: { personalId: true, alunoId: true },
      });
      if (!par) throw new NotFoundException('Vínculo não encontrado.');
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${par.personalId}, 0))) AS lock`;
      await bloquearParDoVinculo(tx, par);
      await tx.$queryRaw`SELECT id FROM vinculos_acompanhamento WHERE id = ${id} FOR NO KEY UPDATE`;
      const vinculo = await tx.vinculoAcompanhamento.findUnique({ where, include: nomes });
      if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      if (vinculo.encerradoEm) return { registro: registro(vinculo, papel), personalId: par.personalId, transicao: false };
      // O consentimento do relatório do ciclo acaba com o vínculo: no mesmo comando que encerra, o
      // compartilhamento é apagado, e as cópias guardadas saem com ele (em cascata), como quando o
      // aluno desliga.
      await tx.$executeRaw`
        WITH encerrado AS (
          UPDATE vinculos_acompanhamento
          SET encerrado_em = clock_timestamp(), encerrado_por_id = ${contaId},
              nome_personal_ao_encerrar = ${nomePersonal(vinculo)}, nome_aluno_ao_encerrar = ${vinculo.aluno.name}
          WHERE id = ${id}
          RETURNING id
        )
        DELETE FROM compartilhamentos_relatorio_ciclo WHERE vinculo_id IN (SELECT id FROM encerrado)`;
      const encerrado = await tx.vinculoAcompanhamento.findUniqueOrThrow({ where, include: nomes });
      return { registro: registro(encerrado, papel), personalId: par.personalId, transicao: true };
    }, { isolationLevel: 'ReadCommitted' });
  }
}
