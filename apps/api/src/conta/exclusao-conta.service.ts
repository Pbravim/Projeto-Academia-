import { randomUUID } from 'node:crypto';

import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';

import { senhaAtualIncorreta } from '../auth/senha/senha.service';
import { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import { PrismaService } from '../prisma/prisma.service';

/** No lugar do hash: não é bcrypt, então nenhuma senha confere. Também é o que marca as linhas anônimas. */
export const SENHA_DE_CONTA_EXCLUIDA = 'conta-excluida';

/** Um personal com muito histórico apaga muitas linhas em cascata; o padrão do Prisma (5 s) seria pouco. */
const TRANSACAO = { isolationLevel: 'ReadCommitted', maxWait: 10_000, timeout: 60_000 } as const;
/** O próprio app pode estar sincronizando na hora: se o banco desfizer a exclusão por impasse, ela recomeça do zero. */
const TENTATIVAS = 3;

interface ContaLida { email: string; password: string; emailVerifiedAt: Date | null }

/**
 * Exclusão imediata e definitiva da conta (LGPD, art. 18, VI). A regra é apagar tudo por padrão: a linha de `users` sai e
 * a cascata do banco leva o resto. O que fica é escolhido um a um em `preservarParaOsAlunos`.
 * Ver `docs/conta-exclusao-e-exportacao.md`.
 */
@Injectable()
export class ExclusaoContaService {
  private readonly logger = new Logger(ExclusaoContaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fila: FilaConviteAcompanhamentoService,
  ) {}

  async excluir(contaId: string, senhaAtual: string): Promise<void> {
    const lida = await this.prisma.user.findUnique({
      where: { id: contaId }, select: { email: true, password: true, emailVerifiedAt: true },
    });
    if (!lida) throw new UnauthorizedException();
    // Fora da transação: o bcrypt é lento de propósito e não deve segurar as travas.
    if (!await bcrypt.compare(senhaAtual, lida.password)) throw senhaAtualIncorreta();
    const personaisComVaga = await this.semImpasse(() => this.prisma.$transaction((tx) => this.apagar(tx, contaId, lida), TRANSACAO));
    for (const personalId of personaisComVaga) {
      try { await this.fila.reconciliar(personalId); }
      catch (erro) { this.logger.error('Falha ao reconciliar após exclusão de conta; o próximo ciclo retomará a fila.', erro); }
    }
  }

  private async semImpasse<T>(trabalho: () => Promise<T>): Promise<T> {
    for (let tentativa = 1; ; tentativa++) {
      try { return await trabalho(); }
      catch (erro) { if (tentativa >= TENTATIVAS || !foiImpasse(erro)) throw erro; }
    }
  }

  /** Devolve os personais que acompanhavam a conta: cada um ganhou uma vaga. */
  private async apagar(tx: Prisma.TransactionClient, contaId: string, lida: ContaLida): Promise<string[]> {
    // Convite endereçado a um e-mail que a conta nunca confirmou pode ser de outra pessoa: esse não é apagado.
    const email = lida.emailVerifiedAt ? lida.email : null;
    // Mesma ordem dos outros fluxos (convite, vínculo, conta), para não haver impasse com aceite, encerramento e publicação.
    await tx.$queryRaw`
      SELECT id FROM convites_acompanhamento
      WHERE personal_id = ${contaId} OR aluno_aguardando_vaga_id = ${contaId} OR lower(email) = lower(${email})
      ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`
      SELECT id FROM vinculos_acompanhamento WHERE personal_id = ${contaId} OR aluno_id = ${contaId} ORDER BY id FOR UPDATE`;
    // `FOR UPDATE`, e não a trava do login: daqui em diante nada novo pode ser ligado à conta, em tabela nenhuma.
    const [conta] = await tx.$queryRaw<{ password: string }[]>`SELECT password FROM users WHERE id = ${contaId} FOR UPDATE`;
    if (!conta) throw new UnauthorizedException();
    if (conta.password !== lida.password) throw senhaAtualIncorreta();

    const comoAluno = await tx.vinculoAcompanhamento.findMany({
      where: { alunoId: contaId }, select: { personalId: true, encerradoEm: true },
    });
    await this.preservarParaOsAlunos(tx, contaId);
    if (email) await tx.conviteAcompanhamento.deleteMany({ where: { email: { equals: email, mode: 'insensitive' } } });
    // Travadas antes: se os dois últimos alunos saem juntos, o segundo espera e já não vê o vínculo do primeiro.
    const anonimas = (await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ANY (${comoAluno.map(({ personalId }) => personalId)}) AND password = ${SENHA_DE_CONTA_EXCLUIDA}
      ORDER BY id FOR UPDATE`).map(({ id }) => id);
    await tx.user.delete({ where: { id: contaId } });
    if (anonimas.length) await this.limparAnonimas(tx, anonimas);
    return [...new Set(comoAluno.filter(({ encerradoEm }) => !encerradoEm).map(({ personalId }) => personalId))];
  }

  /** Linhas anônimas de personais que já saíram: some o que só servia a este aluno, e a linha, se não resta nenhum. */
  private async limparAnonimas(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    await tx.midiaExercicioPrescrito.deleteMany({ where: { personalId: { in: ids }, exercicios: { none: {} } } });
    await tx.user.deleteMany({ where: { id: { in: ids }, vinculosComoPersonal: { none: {} } } });
  }

  /**
   * Fichas, planos, propostas e avaliações publicadas continuam com o aluno que as recebeu. Elas dependem do vínculo, e o
   * vínculo depende de uma conta de personal: ele passa para uma linha anônima, sem nome, e-mail real nem ligação com a
   * conta apagada. Resta só o nome que já estava em cada documento. Vínculo em que nada foi publicado cai na cascata.
   */
  private async preservarParaOsAlunos(tx: Prisma.TransactionClient, contaId: string): Promise<void> {
    const vinculos = await tx.vinculoAcompanhamento.findMany({
      where: {
        personalId: contaId,
        OR: [
          { prescricoes: { some: {} } }, { propostasPlano: { some: {} } }, { planosPrescritos: { some: {} } },
          { avaliacoes: { some: { publicadaEm: { not: null } } } },
        ],
      },
      select: { id: true },
    });
    if (!vinculos.length) return;
    const ids = vinculos.map(({ id }) => id);

    // Do personal, ou consentimento dado a ele: não acompanha o vínculo preservado.
    const doPersonal = { where: { personalId: contaId } };
    await tx.conviteAcompanhamento.deleteMany(doPersonal);
    await tx.vinculoEmConsulta.deleteMany(doPersonal);
    await tx.escolhaVinculoAtivo.deleteMany(doPersonal);
    await tx.geracaoTreinoIa.deleteMany(doPersonal);
    await tx.avaliacaoTreinoIa.deleteMany(doPersonal);
    await tx.pecaDivulgacao.deleteMany(doPersonal);
    const nosVinculos = { where: { vinculoId: { in: ids } } };
    await tx.compartilhamentoRelatorioCiclo.deleteMany(nosVinculos);
    await tx.compartilhamentoSessoes.deleteMany(nosVinculos);
    await tx.retornoSessoes.deleteMany(nosVinculos);
    await tx.compartilhamentoAvaliacao.deleteMany(nosVinculos);
    await tx.compartilhamentoFoto.deleteMany(nosVinculos);
    await tx.avaliacao.deleteMany({ where: { vinculoId: { in: ids }, publicadaEm: null } });

    // Dois uuids sem relação entre si nem com a conta: nada aqui leva de volta a ela.
    const { id: anonimoId } = await tx.user.create({
      data: { email: `conta-excluida-${randomUUID()}@conta-excluida.invalid`, password: SENHA_DE_CONTA_EXCLUIDA },
      select: { id: true },
    });
    await tx.$executeRaw`
      UPDATE vinculos_acompanhamento v SET
        personal_id = ${anonimoId},
        encerrado_em = COALESCE(v.encerrado_em, clock_timestamp()),
        encerrado_por_id = CASE WHEN v.encerrado_em IS NULL OR v.encerrado_por_id = ${contaId} THEN ${anonimoId} ELSE v.encerrado_por_id END,
        nome_personal_ao_encerrar = CASE WHEN v.encerrado_em IS NULL THEN COALESCE(c.nome, p.name) ELSE v.nome_personal_ao_encerrar END,
        nome_aluno_ao_encerrar = CASE WHEN v.encerrado_em IS NULL THEN a.name ELSE v.nome_aluno_ao_encerrar END
      FROM users p LEFT JOIN cadastros_profissionais c ON c.user_id = p.id, users a
      WHERE v.id = ANY (${ids}) AND p.id = v.personal_id AND a.id = v.aluno_id`;
    // Só as mídias que estão em alguma ficha preservada; as outras saem com a conta.
    await tx.midiaExercicioPrescrito.updateMany({
      where: { personalId: contaId, exercicios: { some: { ficha: { prescricao: { vinculoId: { in: ids } } } } } },
      data: { personalId: anonimoId },
    });
  }
}

/**
 * O banco desfez a transação por impasse (40P01) ou conflito de serialização (40001). O Prisma 5 diz isso de três jeitos:
 * P2034; nas escritas à mão, o código do PostgreSQL no `meta`; e, dentro de um `delete` com cascata, um erro
 * "desconhecido" que só traz o código no texto.
 */
function foiImpasse(erro: unknown): boolean {
  if (erro instanceof Prisma.PrismaClientUnknownRequestError) return /\b(40P01|40001)\b|deadlock detected/.test(erro.message);
  return erro instanceof Prisma.PrismaClientKnownRequestError && (erro.code === 'P2034' || erro.meta?.code === '40P01' || erro.meta?.code === '40001');
}
