import type {
  AcessoProfissional,
  FilaRevalidacaoCref,
  PedidoCadastroProfissional,
  ReapresentarCadastroProfissional,
  RevisarCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException, Optional,
} from '@nestjs/common';
import { type CadastroProfissional, Prisma } from '@prisma/client';

import { estaNaLista, PapeisService } from '../papeis/papeis.service';
import { PrismaService } from '../prisma/prisma.service';

import { type ArquivoCip, validarCip } from './cip';
import { agoraCref, carteiraVigente, dataIso, diaCivil, motivoRevalidacao, temAprovacao, vigenciaDaDecisao } from './revalidacao-cref';

const incluirPresencaCip = { cip: { select: { cadastroId: true } } } satisfies Prisma.CadastroProfissionalInclude;
const estadosReapresentaveis = ['DEVOLVIDO', 'CIP_SOLICITADA', 'RECUSADO', 'APROVADO'] as const;
const tamanhoFila = 50;
const selecionarCredencial = { estado: true, aprovadoEm: true, validadeCip: true } as const;

function acessoProfissional(
  cadastro: Pick<CadastroProfissional, keyof typeof selecionarCredencial>, hoje: Date,
): AcessoProfissional | undefined {
  if (!temAprovacao(cadastro)) return undefined;
  if (cadastro.estado !== 'RECUSADO' && carteiraVigente(cadastro, hoje)) return 'ATENDIMENTO';
  return 'CONSULTA';
}

function acessoDto(pedido: CadastroProfissional, hoje: Date): Partial<PedidoCadastroProfissional> {
  const acesso = acessoProfissional(pedido, hoje);
  if (!acesso) return {};
  const motivo = motivoRevalidacao(pedido, hoje);
  return {
    acessoProfissional: acesso,
    ...(pedido.validadeCip && { validadeCip: dataIso(pedido.validadeCip) }),
    ...(pedido.revisaoAnualEm && { revisaoAnualEm: dataIso(pedido.revisaoAnualEm) }),
    ...(motivo && { motivoRevalidacao: motivo }),
  };
}

function pedidoDto(
  pedido: CadastroProfissional & { cip?: { cadastroId: string } | null },
  hoje = diaCivil(agoraCref()),
): PedidoCadastroProfissional {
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
    ...acessoDto(pedido, hoje),
  };
}

function registroAusente(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

@Injectable()
export class CadastroProfissionalService {
  constructor(
    private readonly prisma: PrismaService,
    // Sem ele (testes de unidade antigos), vale só a lista da variável de ambiente.
    @Optional() private readonly papeis?: PapeisService,
  ) {}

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
    await this.exigirRevisor(revisorId);
    const pedidos = await this.prisma.cadastroProfissional.findMany({
      where: { estado: 'PENDENTE', userId: { not: revisorId } },
      orderBy: [{ solicitadoEm: 'asc' }, { id: 'asc' }],
      take: tamanhoFila,
      include: incluirPresencaCip,
    });
    const hoje = diaCivil(agoraCref());
    return pedidos.map((pedido) => pedidoDto(pedido, hoje));
  }

  async listarRevalidacoes(revisorId: string, cursor?: string): Promise<FilaRevalidacaoCref> {
    await this.exigirRevisor(revisorId);
    const hoje = diaCivil(agoraCref());
    const pedidos = await this.prisma.cadastroProfissional.findMany({
      where: {
        estado: 'APROVADO',
        userId: { not: revisorId },
        ...(cursor && { id: { gt: cursor } }),
        OR: [{ validadeCip: null }, { validadeCip: { lt: hoje } }, { revisaoAnualEm: { lte: hoje } }],
      },
      orderBy: { id: 'asc' },
      take: tamanhoFila + 1,
      include: incluirPresencaCip,
    });
    return {
      pedidos: pedidos.slice(0, tamanhoFila).map((pedido) => pedidoDto(pedido, hoje)),
      ...(pedidos.length > tamanhoFila && { proximoCursor: pedidos[tamanhoFila - 1].id }),
    };
  }

  async revisar(revisorId: string, id: string, dados: RevisarCadastroProfissional) {
    await this.exigirRevisor(revisorId);
    const { resultado, motivo, rodada = 1 } = dados;
    const agora = agoraCref();
    const vigencia = vigenciaDaDecisao(dados, agora);
    try {
      // PostgreSQL reavalia o predicado ao obter o lock da linha.
      const pedido = await this.prisma.cadastroProfissional.update({
        where: { id, rodada, estado: 'PENDENTE', NOT: { userId: revisorId } },
        data: { estado: resultado, revisadoEm: agora, revisorId, motivo, ...vigencia },
        include: incluirPresencaCip,
      });
      return pedidoDto(pedido, diaCivil(agora));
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
    const pedido = await this.prisma.$transaction(async (tx) => {
      const atual = await tx.cadastroProfissional.findUnique({ where: { userId } });
      if (!atual) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
      this.validarReapresentacao(atual, rodada, Boolean(cip));
      const alterouCadastro = (['nome', 'numeroRegistro', 'conselhoRegional'] as const).some((campo) => atual[campo] !== dados[campo]);
      const { count } = await tx.cadastroProfissional.updateMany({
        where: { userId, rodada, estado: atual.estado },
        data: {
          ...dados,
          rodada: { increment: 1 },
          estado: 'PENDENTE',
          solicitadoEm: agoraCref(),
          revisadoEm: null,
          revisorId: null,
          motivo: null,
          validadeAnalisada: null,
          ...(alterouCadastro && { validadeCip: null, revisaoAnualEm: null }),
        },
      });
      if (!count) throw new ConflictException('O pedido mudou ou não aceita reapresentação. Atualize a situação.');
      const registro = await tx.cadastroProfissional.findUnique({ where: { userId }, include: incluirPresencaCip });
      if (!registro) throw new NotFoundException('Pedido de cadastro profissional não encontrado.');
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

  private validarReapresentacao(pedido: CadastroProfissional, rodada: number, temCip: boolean): void {
    if (pedido.rodada !== rodada || !estadosReapresentaveis.some((estado) => estado === pedido.estado)) {
      throw new ConflictException('O pedido mudou ou não aceita reapresentação. Atualize a situação.');
    }
    if (!temCip && (pedido.estado === 'CIP_SOLICITADA' || temAprovacao(pedido))) {
      throw new BadRequestException('Anexe uma imagem atual da CIP para a equipe de verificação.');
    }
  }

  async abrirCip(userId: string, cadastroId: string) {
    const revisor = await this.ehRevisor(userId);
    const cip = await this.prisma.cipCadastroProfissional.findFirst({
      where: { cadastroId, cadastro: { estado: { not: 'ENCERRADO' }, ...(!revisor && { userId }) } },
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
    const cadastro = await this.prisma.cadastroProfissional.findUnique({ where: { userId }, select: selecionarCredencial });
    return cadastro !== null && temAprovacao(cadastro);
  }

  async exigirAprovacao(userId: string): Promise<void> {
    if (!(await this.estaAprovado(userId))) {
      throw new ForbiddenException('O cadastro profissional precisa estar aprovado.');
    }
  }

  async podeAtender(userId: string, db: Pick<Prisma.TransactionClient, 'cadastroProfissional'> = this.prisma): Promise<boolean> {
    const cadastro = await db.cadastroProfissional.findUnique({ where: { userId }, select: selecionarCredencial });
    return cadastro !== null && acessoProfissional(cadastro, diaCivil(agoraCref())) === 'ATENDIMENTO';
  }

  async exigirAtendimento(userId: string, db?: Pick<Prisma.TransactionClient, 'cadastroProfissional'>): Promise<void> {
    if (!(await this.podeAtender(userId, db))) {
      throw new ForbiddenException('O atendimento profissional exige uma CIP vigente aprovada.');
    }
  }

  private async exigirRevisor(userId: string): Promise<void> {
    if (!(await this.ehRevisor(userId))) throw new ForbiddenException('Esta conta não pode revisar cadastros profissionais.');
  }

  /** Revisor = administrador (papel na conta) ou conta listada em CADASTRO_PROFISSIONAL_REVISORES. */
  private async ehRevisor(userId: string): Promise<boolean> {
    if (estaNaLista(process.env.CADASTRO_PROFISSIONAL_REVISORES, userId)) return true;
    return (await this.papeis?.ehAdministrador(userId)) ?? false;
  }
}
