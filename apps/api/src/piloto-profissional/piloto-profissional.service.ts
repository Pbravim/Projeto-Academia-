import type { ConsultaEquipePilotoProfissional, ConsultaPilotoProfissional } from '@academia/contracts';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type EstadoCadastroProfissional, type LiberacaoPilotoProfissional, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

function consultaEquipeDto(
  userId: string,
  estadoCadastro: EstadoCadastroProfissional | null,
  liberacao: LiberacaoPilotoProfissional | null,
): ConsultaEquipePilotoProfissional {
  return {
    userId,
    estadoCadastro,
    acessoLiberado: estadoCadastro === 'APROVADO' && liberacao?.revogadoEm === null,
    ultimaLiberacao: liberacao && {
      concedidoPor: liberacao.concedidoPor,
      concedidoEm: liberacao.concedidoEm.toISOString(),
      revogadoPor: liberacao.revogadoPor,
      revogadoEm: liberacao.revogadoEm?.toISOString() ?? null,
    },
  };
}

@Injectable()
export class PilotoProfissionalService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(userId: string): Promise<ConsultaPilotoProfissional> {
    const conta = await this.prisma.user.findFirst({
      where: {
        id: userId,
        cadastroProfissional: { is: { estado: 'APROVADO' } },
        liberacoesPilotoProfissional: { some: { revogadoEm: null } },
      },
      select: { id: true },
    });
    return { acessoLiberado: conta !== null };
  }

  async exigirAcesso(userId: string): Promise<void> {
    if (!(await this.consultar(userId)).acessoLiberado) {
      throw new ForbiddenException('Esta conta não tem acesso ao piloto profissional.');
    }
  }

  async consultarEquipe(operadorId: string, userId: string): Promise<ConsultaEquipePilotoProfissional> {
    this.exigirEquipe(operadorId);
    // As consultas às relações devem observar a mesma versão do cadastro e das liberações.
    const [conta] = await this.prisma.$transaction([this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        cadastroProfissional: { select: { estado: true } },
        liberacoesPilotoProfissional: { orderBy: { id: 'desc' }, take: 1 },
      },
    })], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!conta) throw new NotFoundException('Conta não encontrada.');
    return consultaEquipeDto(userId, conta.cadastroProfissional?.estado ?? null, conta.liberacoesPilotoProfissional[0] ?? null);
  }

  async definirLiberacao(operadorId: string, userId: string, conceder: boolean): Promise<ConsultaEquipePilotoProfissional> {
    this.exigirEquipe(operadorId);
    return this.prisma.$transaction(async (tx) => {
      // A linha da conta serializa as mudanças mesmo antes da primeira liberação.
      const [conta] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE
      `;
      if (!conta) throw new NotFoundException('Conta não encontrada.');

      const [cadastro] = await tx.$queryRaw<{ estado: EstadoCadastroProfissional }[]>`
        SELECT estado::text AS estado FROM cadastros_profissionais WHERE user_id = ${userId} FOR SHARE
      `;
      const estado = cadastro?.estado ?? null;
      if (conceder && estado !== 'APROVADO') {
        throw new ForbiddenException('O cadastro profissional precisa estar aprovado.');
      }

      let liberacao = await tx.liberacaoPilotoProfissional.findFirst({ where: { userId }, orderBy: { id: 'desc' } });
      if (conceder && liberacao?.revogadoEm !== null) {
        liberacao = await tx.liberacaoPilotoProfissional.create({
          data: { userId, concedidoPor: operadorId, concedidoEm: new Date() },
        });
      }
      if (!conceder && liberacao?.revogadoEm === null) {
        liberacao = await tx.liberacaoPilotoProfissional.update({
          where: { id: liberacao.id },
          data: { revogadoPor: operadorId, revogadoEm: new Date() },
        });
      }
      return consultaEquipeDto(userId, estado, liberacao);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private exigirEquipe(userId: string): void {
    const equipe = (process.env.PILOTO_PROFISSIONAL_EQUIPE ?? '').split(',').map((id) => id.trim());
    if (!equipe.includes(userId)) throw new ForbiddenException('Esta conta não pode administrar o piloto profissional.');
  }
}
