import type {
  CompartilhamentoRelatorioCiclo, ConteudoRelatorioCiclo, EnviarRelatorioCiclo, RelatorioCicloRecebido, RelatoriosCicloDoVinculo,
} from '@academia/contracts';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { exigirAcompanhamentoAtivoPelaSituacao, type SituacaoLidaDoVinculo } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { conteudoDoRelatorio } from './relatorio-ciclo-conteudo';

const semCompartilhamento = (falha: unknown) => falha instanceof Prisma.PrismaClientKnownRequestError && falha.code === 'P2003';
const DESLIGADO = 'O compartilhamento do relatório está desligado neste vínculo.';

/**
 * Relatório de ciclo compartilhado (P5). O aparelho do aluno calcula o relatório e envia uma cópia;
 * o personal do vínculo a lê. Só existe cópia enquanto o aluno mantém o compartilhamento ligado:
 * desligar apaga tudo.
 */
@Injectable()
export class RelatoriosCicloService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  /** A escolha do aluno neste vínculo, ativo ou encerrado. */
  compartilhamento(alunoId: string, vinculoId: string): Promise<CompartilhamentoRelatorioCiclo> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculoDoAluno(tx, alunoId, vinculoId, 'consulta');
      return this.escolha(tx, vinculoId);
    });
  }

  /**
   * Ligar exige vínculo ativo e é idempotente (a data da primeira vez fica). Desligar vale também
   * depois do encerramento e apaga as cópias junto, pela cascata do banco.
   */
  alterar(alunoId: string, vinculoId: string, compartilhando: boolean): Promise<CompartilhamentoRelatorioCiclo> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculoDoAluno(tx, alunoId, vinculoId, compartilhando ? 'ativo' : 'qualquer');
      if (compartilhando) await tx.compartilhamentoRelatorioCiclo.upsert({ where: { vinculoId }, create: { vinculoId }, update: {} });
      else await tx.compartilhamentoRelatorioCiclo.deleteMany({ where: { vinculoId } });
      return this.escolha(tx, vinculoId);
    });
  }

  /** Guarda a cópia do relatório do plano; a anterior do mesmo plano é substituída. */
  async enviar(alunoId: string, vinculoId: string, dados: EnviarRelatorioCiclo): Promise<{ atualizadoEm: string }> {
    const conteudo = conteudoDoRelatorio(dados) as unknown as Prisma.InputJsonValue;
    const atualizadoEm = new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        const situacao = await this.vinculoDoAluno(tx, alunoId, vinculoId, 'ativo');
        // A cópia é conteúdo novo para o personal: recusada no Modo de consulta (#150). Consultar e desligar seguem abertos.
        await exigirAcompanhamentoAtivoPelaSituacao(tx, vinculoId, situacao);
        if (!await tx.compartilhamentoRelatorioCiclo.findUnique({ where: { vinculoId } })) throw new ForbiddenException(DESLIGADO);
        // Só o ciclo de um plano que este personal publicou para este aluno.
        const plano = await tx.planoPrescrito.findUnique({ where: { id_versao: { id: dados.planoId, versao: dados.versao } }, select: { vinculoId: true } });
        if (plano?.vinculoId !== vinculoId) throw new NotFoundException('Plano não encontrado.');
        await tx.relatorioCiclo.upsert({
          where: { vinculoId_planoId: { vinculoId, planoId: dados.planoId } },
          create: { vinculoId, planoId: dados.planoId, versao: dados.versao, conteudo, atualizadoEm },
          update: { versao: dados.versao, conteudo, atualizadoEm },
        });
      });
    } catch (falha) {
      // O aluno desligou em outro aparelho no meio do envio: a cópia não entra.
      if (semCompartilhamento(falha)) throw new ForbiddenException(DESLIGADO);
      throw falha;
    }
    return { atualizadoEm: atualizadoEm.toISOString() };
  }

  /** O que o personal do vínculo ativo vê: se o aluno compartilha e as cópias, da mais recente para a mais antiga. */
  recebidos(personalId: string, vinculoId: string): Promise<RelatoriosCicloDoVinculo> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      if (!await tx.compartilhamentoRelatorioCiclo.findUnique({ where: { vinculoId } })) return { compartilhando: false, relatorios: [] };
      const copias = await tx.relatorioCiclo.findMany({ where: { vinculoId }, orderBy: [{ atualizadoEm: 'desc' }, { planoId: 'asc' }] });
      const planos = copias.length ? await tx.planoPrescrito.findMany({
        where: { OR: copias.map(({ planoId, versao }) => ({ id: planoId, versao })) }, select: { id: true, nome: true },
      }) : [];
      const nomes = new Map(planos.map(({ id, nome }) => [id, nome]));
      return {
        compartilhando: true,
        relatorios: copias.map((copia): RelatorioCicloRecebido => ({
          ...(copia.conteudo as unknown as ConteudoRelatorioCiclo),
          planoId: copia.planoId, versao: copia.versao, nomePlano: nomes.get(copia.planoId) ?? '', atualizadoEm: copia.atualizadoEm.toISOString(),
        })),
      };
    });
  }

  private async escolha(tx: Prisma.TransactionClient, vinculoId: string): Promise<CompartilhamentoRelatorioCiclo> {
    const linha = await tx.compartilhamentoRelatorioCiclo.findUnique({ where: { vinculoId } });
    return { compartilhando: Boolean(linha), desde: linha?.concedidoEm.toISOString() ?? null };
  }

  /**
   * Vínculo de outro aluno responde igual a vínculo que não existe. Quem vai gravar (`ativo` ou
   * `qualquer`) trava a linha do vínculo: ligar duas vezes ao mesmo tempo entra em fila, e ligar ou
   * enviar espera um encerramento em curso terminar antes de decidir. A mesma consulta traz o que
   * o envio precisa saber do Modo de consulta.
   */
  private async vinculoDoAluno(tx: Prisma.TransactionClient, alunoId: string, vinculoId: string, modo: 'consulta' | 'qualquer' | 'ativo'): Promise<SituacaoLidaDoVinculo> {
    if (modo === 'consulta') {
      if (!await tx.vinculoAcompanhamento.findFirst({ where: { id: vinculoId, alunoId }, select: { id: true } })) throw new NotFoundException('Vínculo não encontrado.');
      return {};
    }
    const soAtivo = modo === 'ativo' ? Prisma.sql`AND encerrado_em IS NULL` : Prisma.empty;
    const [vinculo] = await tx.$queryRaw<({ id: string } & SituacaoLidaDoVinculo)[]>`
      SELECT id, clock_timestamp() AS agora,
        EXISTS (SELECT 1 FROM vinculos_em_consulta q WHERE q.vinculo_id = vinculos_acompanhamento.id) AS "emConsulta",
        (SELECT a.vigencia_inicio FROM assinaturas_profissionais a WHERE a.user_id = vinculos_acompanhamento.personal_id) AS "vigenciaInicio",
        (SELECT a.vigencia_fim FROM assinaturas_profissionais a WHERE a.user_id = vinculos_acompanhamento.personal_id) AS "vigenciaFim"
      FROM vinculos_acompanhamento WHERE id = ${vinculoId} AND aluno_id = ${alunoId} ${soAtivo} FOR NO KEY UPDATE`;
    if (!vinculo) throw new NotFoundException(modo === 'ativo' ? 'Vínculo ativo não encontrado.' : 'Vínculo não encontrado.');
    return vinculo;
  }
}
