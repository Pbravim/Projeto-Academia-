import type { ConsultaEquipePilotoProfissional, ConsultaPilotoProfissional, ListaEquipePilotoProfissional } from '@academia/contracts';
import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { type CadastroProfissional, type LiberacaoPilotoProfissional, Prisma } from '@prisma/client';

import { acessoDaAssinaturaDaConta, atendimentoSuspenso, exigirAssinaturaParaAtender } from '../assinatura-profissional/acesso-assinatura';
import { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { temAprovacao } from '../cadastro-profissional/revalidacao-cref';
import { estaNaLista, PapeisService } from '../papeis/papeis.service';
import { PrismaService } from '../prisma/prisma.service';

type Aprovacao = Pick<CadastroProfissional, 'estado' | 'aprovadoEm'>;
const selecionarAprovacao = { estado: true, aprovadoEm: true } as const;
const tamanhoDaLista = 50;

function podeConsultarPiloto(cadastro: Aprovacao | null | undefined): boolean {
  return Boolean(cadastro && cadastro.estado !== 'RECUSADO' && temAprovacao(cadastro));
}

function consultaEquipeDto(
  userId: string,
  cadastro: Aprovacao | null,
  liberacao: LiberacaoPilotoProfissional | null,
): ConsultaEquipePilotoProfissional {
  return {
    userId,
    estadoCadastro: cadastro?.estado ?? null,
    acessoLiberado: podeConsultarPiloto(cadastro) && liberacao?.revogadoEm === null,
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly cadastro: CadastroProfissionalService,
    // Sem ele (testes de unidade antigos), vale só a lista da variável de ambiente.
    @Optional() private readonly papeis?: PapeisService,
  ) {}

  async consultar(userId: string, db: Pick<Prisma.TransactionClient, 'user'> = this.prisma): Promise<ConsultaPilotoProfissional> {
    const conta = await db.user.findFirst({
      where: {
        id: userId,
        liberacoesPilotoProfissional: { some: { revogadoEm: null } },
      },
      select: { cadastroProfissional: { select: selecionarAprovacao } },
    });
    return { acessoLiberado: podeConsultarPiloto(conta?.cadastroProfissional) };
  }

  async exigirAcesso(userId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const liberado = !tx || await this.bloquearHabilitacao(userId, tx);
    if (!liberado || !(await this.consultar(userId, tx)).acessoLiberado) {
      throw new ForbiddenException('Esta conta não tem acesso ao piloto profissional.');
    }
  }

  /**
   * Atendimento = habilitação (liberação do piloto + CIP vigente) e assinatura fora do Modo de
   * consulta. Quem nunca teve assinatura não é restringido por ela; no Prazo de tolerância o
   * atendimento aos alunos atuais continua (novos vínculos têm gate próprio nos convites).
   */
  async podeAtender(userId: string, tx?: Prisma.TransactionClient): Promise<boolean> {
    if (!(await this.habilitadoParaAtender(userId, tx))) return false;
    return !atendimentoSuspenso(await acessoDaAssinaturaDaConta(tx ?? this.prisma, userId));
  }

  async exigirAtendimento(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    if (!(await this.habilitadoParaAtender(userId, tx))) {
      throw new ForbiddenException('Esta conta não pode realizar novos atendimentos no piloto profissional.');
    }
    await exigirAssinaturaParaAtender(tx, userId);
  }

  private async habilitadoParaAtender(userId: string, tx?: Prisma.TransactionClient): Promise<boolean> {
    const liberado = tx ? await this.bloquearHabilitacao(userId, tx) : (await this.consultar(userId)).acessoLiberado;
    return liberado && await this.cadastro.podeAtender(userId, tx);
  }

  private async bloquearHabilitacao(userId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    // A revisão e a revogação da liberação disputam estes locks com a nova ação.
    await tx.$queryRaw`SELECT id FROM cadastros_profissionais WHERE user_id = ${userId} FOR SHARE`;
    const [liberacao] = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM liberacoes_piloto_profissional WHERE user_id = ${userId} AND revogado_em IS NULL FOR SHARE
    `;
    return Boolean(liberacao);
  }

  async consultarEquipe(operadorId: string, userId: string): Promise<ConsultaEquipePilotoProfissional> {
    await this.exigirEquipe(operadorId);
    // As consultas às relações devem observar a mesma versão do cadastro e das liberações.
    const [conta] = await this.prisma.$transaction([this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        cadastroProfissional: { select: selecionarAprovacao },
        liberacoesPilotoProfissional: { orderBy: { id: 'desc' }, take: 1 },
      },
    })], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!conta) throw new NotFoundException('Conta não encontrada.');
    return consultaEquipeDto(userId, conta.cadastroProfissional, conta.liberacoesPilotoProfissional[0] ?? null);
  }

  /**
   * Contas que a equipe pode liberar (cadastro aprovado) ou revogar (liberação ainda ativa,
   * mesmo que o cadastro tenha voltado para revisão). Paginada pelo id do cadastro.
   */
  async listarEquipe(operadorId: string, cursor?: string): Promise<ListaEquipePilotoProfissional> {
    await this.exigirEquipe(operadorId);
    const cadastros = await this.prisma.cadastroProfissional.findMany({
      where: {
        ...(cursor && { id: { gt: cursor } }),
        OR: [
          { estado: 'APROVADO' },
          { estado: { not: 'ENCERRADO' }, user: { liberacoesPilotoProfissional: { some: { revogadoEm: null } } } },
        ],
      },
      orderBy: { id: 'asc' },
      take: tamanhoDaLista + 1,
      select: {
        id: true, userId: true, nome: true, numeroRegistro: true, conselhoRegional: true, ...selecionarAprovacao,
        user: { select: { liberacoesPilotoProfissional: { orderBy: { id: 'desc' }, take: 1 } } },
      },
    });
    const pagina = cadastros.slice(0, tamanhoDaLista);
    return {
      contas: pagina.map(({ user, userId, nome, numeroRegistro, conselhoRegional, ...aprovacao }) => ({
        ...consultaEquipeDto(userId, aprovacao, user.liberacoesPilotoProfissional[0] ?? null),
        nome, numeroRegistro, conselhoRegional,
      })),
      ...(cadastros.length > tamanhoDaLista && { proximoCursor: pagina[pagina.length - 1].id }),
    };
  }

  async definirLiberacao(operadorId: string, userId: string, conceder: boolean): Promise<ConsultaEquipePilotoProfissional> {
    await this.exigirEquipe(operadorId);
    return this.prisma.$transaction(async (tx) => {
      // A linha da conta serializa as mudanças mesmo antes da primeira liberação.
      const [conta] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE
      `;
      if (!conta) throw new NotFoundException('Conta não encontrada.');

      const [cadastro] = await tx.$queryRaw<Aprovacao[]>`
        SELECT estado::text AS estado, aprovado_em AS "aprovadoEm" FROM cadastros_profissionais WHERE user_id = ${userId} FOR SHARE
      `;
      if (conceder && cadastro?.estado !== 'APROVADO') {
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
      return consultaEquipeDto(userId, cadastro ?? null, liberacao);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  /** Equipe = administrador (papel na conta) ou conta listada em PILOTO_PROFISSIONAL_EQUIPE. */
  private async exigirEquipe(userId: string): Promise<void> {
    if (estaNaLista(process.env.PILOTO_PROFISSIONAL_EQUIPE, userId)) return;
    if (await this.papeis?.ehAdministrador(userId)) return;
    throw new ForbiddenException('Esta conta não pode administrar o piloto profissional.');
  }
}
