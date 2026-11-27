import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type {
  AceiteConviteAcompanhamento,
  ConsultaConviteAcompanhamento,
  EntregaConviteAcompanhamento,
  VinculoAceito,
} from '@academia/contracts';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { ConviteAcompanhamento, Prisma } from '@prisma/client';

import { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { PrismaService } from '../prisma/prisma.service';

import { CONVITE_VALIDADE_HORAS, ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';

interface Conta {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
}
type Convite = ConviteAcompanhamento & { vinculo: { id: string; alunoId: string } | null };
const includeVinculo = { vinculo: { select: { id: true, alunoId: true } } } as const;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function situacao(convite: Convite, conta: Conta, agora: Date): AceiteConviteAcompanhamento | null {
  if (convite.personalId === conta.id) return { estado: 'invalido' };
  if (convite.email !== conta.email) return { estado: 'conta-incorreta' };
  if (convite.vinculo && convite.vinculo.alunoId !== conta.id) return { estado: 'conta-incorreta' };
  if (!convite.vinculo && convite.expiraEm <= agora) return { estado: 'expirado' };
  if (!conta.emailVerifiedAt) return { estado: 'confirmar-email' };
  return convite.vinculo ? { estado: 'aceito', vinculoId: convite.vinculo.id } : null;
}

async function ativarVinculo(tx: Prisma.TransactionClient, personalId: string, alunoId: string, agora: Date) {
  // O índice parcial arbitra aceites concorrentes de convites diferentes para o mesmo par.
  await tx.$executeRaw`
    INSERT INTO vinculos_acompanhamento (id, personal_id, aluno_id, iniciado_em)
    VALUES (${randomUUID()}, ${personalId}, ${alunoId}, ${agora})
    ON CONFLICT (personal_id, aluno_id) WHERE encerrado_em IS NULL DO NOTHING`;
  return tx.vinculoAcompanhamento.findFirstOrThrow({
    where: { personalId, alunoId, encerradoEm: null },
    select: { id: true },
  });
}

@Injectable()
export class ConviteAcompanhamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profissionais: CadastroProfissionalService,
    private readonly mailer: ConviteAcompanhamentoMailer,
  ) {}

  async enviar(personalId: string, email: string): Promise<EntregaConviteAcompanhamento> {
    await this.profissionais.exigirAprovacao(personalId);
    const token = randomBytes(32).toString('hex');
    const criadoEm = new Date();
    const expiraEm = new Date(criadoEm.getTime() + CONVITE_VALIDADE_HORAS * 3_600_000);
    await this.prisma.conviteAcompanhamento.create({
      data: { personalId, email, tokenHash: hash(token), criadoEm, expiraEm },
    });
    const enviado = await this.mailer.send(email, token);
    return { estado: enviado ? 'enviado' : 'falha-entrega' };
  }

  async consultar(conta: Conta, token: string): Promise<ConsultaConviteAcompanhamento> {
    const convite = await this.prisma.conviteAcompanhamento.findUnique({
      where: { tokenHash: hash(token) },
      include: includeVinculo,
    });
    if (!convite) return { estado: 'invalido' };
    const estado = situacao(convite, conta, new Date());
    if (estado) return estado;
    if (!(await this.profissionais.estaAprovado(convite.personalId))) return { estado: 'personal-indisponivel' };
    const { pedido } = await this.profissionais.consultar(convite.personalId);
    if (pedido?.estado !== 'APROVADO') return { estado: 'personal-indisponivel' };
    return { estado: 'disponivel', personal: pedido.nome, expiraEm: convite.expiraEm.toISOString() };
  }

  aceitar(contaId: string, token: string): Promise<AceiteConviteAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM convites_acompanhamento WHERE token_hash = ${hash(token)} FOR UPDATE`;
      if (!linha) return { estado: 'invalido' };
      const [conta] = await tx.$queryRaw<Conta[]>`
        SELECT id, email, email_verified_at AS "emailVerifiedAt" FROM users WHERE id = ${contaId} FOR SHARE`;
      if (!conta) throw new UnauthorizedException();
      const convite = await tx.conviteAcompanhamento.findUniqueOrThrow({
        where: { id: linha.id }, include: includeVinculo,
      });
      return situacao(convite, conta, new Date()) ?? this.consumir(tx, convite, conta);
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async consumir(tx: Prisma.TransactionClient, convite: Convite, conta: Conta): Promise<AceiteConviteAcompanhamento> {
    // A revalidação usa a política do cadastro profissional e mantém sua linha estável até o commit.
    await tx.$queryRaw`SELECT id FROM cadastros_profissionais WHERE user_id = ${convite.personalId} FOR SHARE`;
    if (!(await this.profissionais.estaAprovado(convite.personalId, tx))) return { estado: 'personal-indisponivel' };
    const agora = new Date();
    if (convite.expiraEm <= agora) return { estado: 'expirado' };
    const vinculo = await ativarVinculo(tx, convite.personalId, conta.id, agora);
    await tx.conviteAcompanhamento.update({
      where: { id: convite.id }, data: { aceitoEm: agora, vinculoId: vinculo.id },
    });
    return { estado: 'aceito', vinculoId: vinculo.id } satisfies VinculoAceito;
  }
}
