import type {
  PedidoCadastroProfissional,
  ReapresentarCadastroProfissional,
  RevisarCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException,
} from '@nestjs/common';
import { type CadastroProfissional, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { type ArquivoCip, validarCip } from './cip';

const incluirPresencaCip = { cip: { select: { cadastroId: true } } } satisfies Prisma.CadastroProfissionalInclude;
const estadosReapresentaveis = ['DEVOLVIDO', 'CIP_SOLICITADA', 'RECUSADO'] as const;

function pedidoDto(pedido: CadastroProfissional & { cip?: { cadastroId: string } | null }): PedidoCadastroProfissional {
  return {
    id: pedido.id,
    nome: pedido.nome,
    numeroRegistro: pedido.numeroRegistro,
    conselhoRegional: pedido.conselhoRegional,
    estado: pedido.estado,
    solicitadoEm: pedido.solicitadoEm.toISOString(),
    revisadoEm: pedido.revisadoEm?.toISOString() ?? null,
    ...(pedido.motivo ? { motivo: pedido.motivo } : {}),
    ...(pedido.rodada > 1 ? { rodada: pedido.rodada } : {}),
    ...(pedido.cip ? { temCip: true } : {}),
    ...(pedido.encerradoEm ? { encerradoEm: pedido.encerradoEm.toISOString() } : {}),
  };
}

function registroAusente(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

@Injectable()
export class CadastroProfissionalService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(userId: string) {
    const pedido = await this.prisma.cadastroProfissional.findUnique({ where: { userId }, include: incluirPresencaCip });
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
      include: incluirPresencaCip,
    });
    return pedidos.map(pedidoDto);
  }

  async revisar(revisorId: string, id: string, { resultado, motivo, rodada = 1 }: RevisarCadastroProfissional) {
    this.exigirRevisor(revisorId);
    try {
      // PostgreSQL reavalia o predicado ao obter o lock da linha.
      const pedido = await this.prisma.cadastroProfissional.update({
        where: { id, rodada, estado: 'PENDENTE', NOT: { userId: revisorId } },
        data: { estado: resultado, revisadoEm: new Date(), revisorId, ...(motivo === undefined ? {} : { motivo }) },
        include: incluirPresencaCip,
      });
      return pedidoDto(pedido);
    } catch (error) {
      if (!registroAusente(error)) throw error;
      const pedido = await this.prisma.cadastroProfissional.findUnique({ where: { id }, select: { userId: true } });
      if (!pedido) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
      if (pedido.userId === revisorId) throw new ForbiddenException('O titular não pode revisar o próprio pedido.');
      throw new ConflictException('Este pedido ou a rodada de revisão mudou. Atualize a fila.');
    }
  }

  async reapresentar(userId: string, { rodada, ...dados }: ReapresentarCadastroProfissional, arquivo?: ArquivoCip) {
    const cip = arquivo && validarCip(arquivo);
    const estadosPermitidos = estadosReapresentaveis.filter((estado) => cip || estado !== 'CIP_SOLICITADA');
    const pedido = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.cadastroProfissional.updateMany({
        where: { userId, rodada, estado: { in: estadosPermitidos } },
        data: {
          ...dados,
          rodada: { increment: 1 },
          estado: 'PENDENTE',
          solicitadoEm: new Date(),
          revisadoEm: null,
          revisorId: null,
          motivo: null,
        },
      });
      const registro = await tx.cadastroProfissional.findUnique({ where: { userId }, include: incluirPresencaCip });
      if (!registro) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
      if (!count) this.rejeitarReapresentacao(registro, rodada, Boolean(cip));
      if (cip) {
        try {
          await tx.cipCadastroProfissional.upsert({
            where: { cadastroId: registro.id },
            create: { ...cip, cadastroId: registro.id },
            update: cip,
            select: { cadastroId: true },
          });
        } catch {
          // Detalhes de erros do banco podem conter os bytes da imagem.
          throw new InternalServerErrorException('Não foi possível armazenar a CIP.');
        }
        return { ...registro, cip: { cadastroId: registro.id } };
      }
      return registro;
    });
    return pedidoDto(pedido);
  }

  private rejeitarReapresentacao(pedido: CadastroProfissional, rodada: number, temCip: boolean): never {
    if (!temCip && pedido.rodada === rodada && pedido.estado === 'CIP_SOLICITADA') {
      throw new BadRequestException('Anexe a CIP solicitada pela equipe de verificação.');
    }
    throw new ConflictException('O pedido mudou ou não aceita reapresentação. Atualize a situação.');
  }

  async abrirCip(userId: string, cadastroId: string) {
    const cip = await this.prisma.cipCadastroProfissional.findFirst({
      where: { cadastroId, cadastro: { estado: { not: 'ENCERRADO' }, ...(!this.ehRevisor(userId) && { userId }) } },
      select: { tipo: true, conteudo: true },
    });
    if (!cip) throw new NotFoundException('CIP não encontrada.');
    return cip;
  }

  async encerrar(userId: string) {
    const pedido = await this.prisma.$transaction(async (tx) => {
      const atualizado = await tx.cadastroProfissional.updateMany({
        where: { userId, estado: { not: 'ENCERRADO' } },
        data: { estado: 'ENCERRADO', encerradoEm: new Date() },
      });
      const registro = await tx.cadastroProfissional.findUnique({ where: { userId } });
      if (!registro) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
      if (atualizado.count) await tx.cipCadastroProfissional.deleteMany({ where: { cadastroId: registro.id } });
      return registro;
    });
    return pedidoDto(pedido);
  }

  async estaAprovado(userId: string): Promise<boolean> {
    const cadastro = await this.prisma.cadastroProfissional.findUnique({ where: { userId }, select: { estado: true } });
    return cadastro?.estado === 'APROVADO';
  }

  async exigirAprovacao(userId: string): Promise<void> {
    if (!(await this.estaAprovado(userId))) {
      throw new ForbiddenException('O cadastro profissional precisa estar aprovado.');
    }
  }

  private exigirRevisor(userId: string): void {
    if (!this.ehRevisor(userId)) throw new ForbiddenException('Esta conta não pode revisar cadastros profissionais.');
  }

  private ehRevisor(userId: string): boolean {
    const revisores = (process.env.CADASTRO_PROFISSIONAL_REVISORES ?? '').split(',').map((id) => id.trim());
    return revisores.includes(userId);
  }
}
