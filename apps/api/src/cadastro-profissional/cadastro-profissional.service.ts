import type {
  PedidoCadastroProfissional,
  ResultadoRevisaoProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type CadastroProfissional, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

function pedidoDto(pedido: CadastroProfissional): PedidoCadastroProfissional {
  return {
    id: pedido.id,
    nome: pedido.nome,
    numeroRegistro: pedido.numeroRegistro,
    conselhoRegional: pedido.conselhoRegional,
    estado: pedido.estado,
    solicitadoEm: pedido.solicitadoEm.toISOString(),
    revisadoEm: pedido.revisadoEm?.toISOString() ?? null,
  };
}

@Injectable()
export class CadastroProfissionalService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(userId: string) {
    const pedido = await this.prisma.cadastroProfissional.findUnique({ where: { userId } });
    return { pedido: pedido ? pedidoDto(pedido) : null };
  }

  async solicitar(userId: string, dados: SolicitarCadastroProfissional) {
    const { nome, numeroRegistro, conselhoRegional } = dados;
    try {
      const pedido = await this.prisma.cadastroProfissional.create({
        data: { userId, nome, numeroRegistro, conselhoRegional },
      });
      return pedidoDto(pedido);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Esta conta já tem um pedido de cadastro profissional.');
      }
      throw error;
    }
  }

  async listarPendentes(revisorId: string) {
    this.exigirRevisor(revisorId);
    const pedidos = await this.prisma.cadastroProfissional.findMany({
      where: { estado: 'PENDENTE', userId: { not: revisorId } },
      orderBy: [{ solicitadoEm: 'asc' }, { id: 'asc' }],
      take: 50,
    });
    return pedidos.map(pedidoDto);
  }

  async revisar(revisorId: string, id: string, resultado: ResultadoRevisaoProfissional) {
    this.exigirRevisor(revisorId);
    try {
      // PostgreSQL reavalia o predicado ao obter o lock da linha.
      const pedido = await this.prisma.cadastroProfissional.update({
        where: { id, estado: 'PENDENTE', NOT: { userId: revisorId } },
        data: { estado: resultado, revisadoEm: new Date(), revisorId },
      });
      return pedidoDto(pedido);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2025') throw error;
      const pedido = await this.prisma.cadastroProfissional.findUnique({ where: { id }, select: { userId: true } });
      if (!pedido) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
      if (pedido.userId === revisorId) throw new ForbiddenException('O titular não pode revisar o próprio pedido.');
      throw new ConflictException('Este pedido já foi revisado.');
    }
  }

  async estaAprovado(userId: string, db: Prisma.TransactionClient = this.prisma): Promise<boolean> {
    const cadastro = await db.cadastroProfissional.findUnique({ where: { userId }, select: { estado: true } });
    return cadastro?.estado === 'APROVADO';
  }

  async exigirAprovacao(userId: string): Promise<void> {
    if (!(await this.estaAprovado(userId))) {
      throw new ForbiddenException('O cadastro profissional precisa estar aprovado.');
    }
  }

  private exigirRevisor(userId: string): void {
    const revisores = (process.env.CADASTRO_PROFISSIONAL_REVISORES ?? '').split(',').map((id) => id.trim());
    if (!revisores.includes(userId)) throw new ForbiddenException('Esta conta não pode revisar cadastros profissionais.');
  }
}
