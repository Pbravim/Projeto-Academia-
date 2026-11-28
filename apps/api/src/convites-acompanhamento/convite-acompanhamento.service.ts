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
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { bloquearParDoVinculo } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { CONVITE_VALIDADE_HORAS, ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';

interface Conta {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
}
const includeVinculo = { vinculo: { select: { id: true, alunoId: true, encerradoEm: true } } } as const;
type Convite = Prisma.ConviteAcompanhamentoGetPayload<{ include: typeof includeVinculo }>;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function situacao(convite: Convite, conta: Conta, agora: Date): AceiteConviteAcompanhamento | null {
  if (convite.personalId === conta.id) return { estado: 'invalido' };
  if (convite.email !== conta.email) return { estado: 'conta-incorreta' };
  if (convite.vinculo && convite.vinculo.alunoId !== conta.id) return { estado: 'conta-incorreta' };
  if (!convite.vinculo && convite.expiraEm <= agora) return { estado: 'expirado' };
  if (!conta.emailVerifiedAt) return { estado: 'confirmar-email' };
  if (!convite.vinculo) return null;
  return {
    estado: convite.vinculo.encerradoEm ? 'vinculo-encerrado' : 'aceito',
    vinculoId: convite.vinculo.id,
  };
}

async function emitidoAntesDoEncerramento(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>, convite: ConviteAcompanhamento, alunoId: string,
): Promise<boolean> {
  const [linha] = await db.$queryRaw<{ anterior: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM vinculos_acompanhamento AS v
      JOIN convites_acompanhamento AS c ON c.id = ${convite.id}
      WHERE v.personal_id = ${convite.personalId} AND v.aluno_id = ${alunoId}
        AND v.encerrado_em >= c.criado_em
    ) AS anterior`;
  return linha.anterior;
}

async function ativarVinculo(tx: Prisma.TransactionClient, personalId: string, alunoId: string, agora: Date) {
  // O lock do par cobre a leitura do vínculo que o índice parcial seleciona.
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
    private readonly piloto: PilotoProfissionalService,
    private readonly mailer: ConviteAcompanhamentoMailer,
  ) {}

  async enviar(personalId: string, email: string): Promise<EntregaConviteAcompanhamento> {
    const token = randomBytes(32).toString('hex');
    await this.prisma.$transaction(async (tx) => {
      await this.piloto.exigirAtendimento(personalId, tx);
      await tx.$executeRaw`
        INSERT INTO convites_acompanhamento (id, personal_id, email, token_hash, criado_em, expira_em)
        SELECT ${randomUUID()}, ${personalId}, ${email}, ${hash(token)}, agora,
               agora + ${CONVITE_VALIDADE_HORAS} * interval '1 hour'
        FROM (SELECT clock_timestamp() AS agora) AS emissao`;
    }, { isolationLevel: 'ReadCommitted' });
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
    if (await emitidoAntesDoEncerramento(this.prisma, convite, conta.id)) return { estado: 'invalido' };
    if (!(await this.piloto.podeAtender(convite.personalId))) return { estado: 'personal-indisponivel' };
    const { pedido } = await this.profissionais.consultar(convite.personalId);
    if (pedido?.acessoProfissional !== 'ATENDIMENTO') return { estado: 'personal-indisponivel' };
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
    if (!(await this.piloto.podeAtender(convite.personalId, tx))) return { estado: 'personal-indisponivel' };
    await bloquearParDoVinculo(tx, { personalId: convite.personalId, alunoId: conta.id });
    if (await emitidoAntesDoEncerramento(tx, convite, conta.id)) return { estado: 'invalido' };
    const agora = new Date();
    if (convite.expiraEm <= agora) return { estado: 'expirado' };
    const vinculo = await ativarVinculo(tx, convite.personalId, conta.id, agora);
    await tx.conviteAcompanhamento.update({
      where: { id: convite.id }, data: { aceitoEm: agora, vinculoId: vinculo.id },
    });
    return { estado: 'aceito', vinculoId: vinculo.id } satisfies VinculoAceito;
  }
}
