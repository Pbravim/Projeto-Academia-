import type { CodigoEscolhaVinculosAtivos, ConsultaReducaoCapacidade, VinculoNaReducaoCapacidade } from '@academia/contracts';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import {
  capacidadeFutura, contasComReativacaoPendente, lerCapacidadeDaConta, ORDEM_DE_PERMANENCIA, reativarVinculosEmConsulta, travarCapacidade,
} from './reducao-capacidade';

const CONTAS_POR_VARREDURA = 100;

const MENSAGENS: Record<CodigoEscolhaVinculosAtivos, string> = {
  ESCOLHA_ACIMA_DO_LIMITE: 'A escolha tem mais vínculos do que o limite de alunos ativos que passa a valer.',
  ESCOLHA_COM_VINCULO_INVALIDO: 'A escolha só aceita vínculos ativos da própria conta.',
  ESCOLHA_SEM_REDUCAO_PROGRAMADA: 'Não há redução do limite de alunos ativos programada: não há o que escolher.',
};

/** Erro tipado da escolha prévia recusada: 400 com `code` estável para o app. */
export class EscolhaVinculosAtivosException extends BadRequestException {
  constructor(readonly code: CodigoEscolhaVinculosAtivos) {
    super({ statusCode: 400, code, message: MENSAGENS[code] });
  }
}

type Leitor = Pick<Prisma.TransactionClient, '$queryRaw'>;
type VinculoLido = Omit<VinculoNaReducaoCapacidade, 'iniciadoEm'> & { iniciadoEm: Date };

/**
 * Resultado da redução de capacidade, capacidade futura e escolha prévia dos vínculos que
 * continuam ativos (#111). A redução em si é aplicada pelos eventos da assinatura
 * (`AssinaturaProfissionalService`); aqui ficam a leitura, a escolha e a varredura de reativação.
 */
@Injectable()
export class ReducaoCapacidadeService {
  private readonly logger = new Logger(ReducaoCapacidadeService.name);
  private cursorVarredura = '';

  constructor(private readonly prisma: PrismaService) {}

  consultar(userId: string): Promise<ConsultaReducaoCapacidade> {
    return this.ler(this.prisma, userId);
  }

  /**
   * Grava a escolha prévia, substituindo a anterior. Vale sob o lock de capacidade: a escolha é
   * conferida contra o limite futuro e os vínculos que existem naquele instante, e uma redução
   * concorrente a encontra inteira ou não a encontra.
   */
  escolher(userId: string, vinculoIds: readonly string[]): Promise<ConsultaReducaoCapacidade> {
    const escolhidos = [...new Set(vinculoIds)];
    return this.prisma.$transaction(async (tx) => {
      await travarCapacidade(tx, userId);
      const conta = await lerCapacidadeDaConta(tx, userId);
      const limiteFuturo = conta ? capacidadeFutura(conta).limiteFuturo : 0;
      const reducaoProgramada = conta !== undefined && limiteFuturo < conta.limite;
      const validos = escolhidos.length ? await tx.$queryRaw<{ id: string }[]>`
        SELECT v.id FROM vinculos_acompanhamento v
        WHERE v.personal_id = ${userId} AND v.encerrado_em IS NULL AND v.id = ANY(${escolhidos}::text[])
          AND NOT EXISTS (SELECT 1 FROM vinculos_em_consulta q WHERE q.vinculo_id = v.id)` : [];
      if (validos.length !== escolhidos.length) throw new EscolhaVinculosAtivosException('ESCOLHA_COM_VINCULO_INVALIDO');
      if (escolhidos.length > limiteFuturo) throw new EscolhaVinculosAtivosException('ESCOLHA_ACIMA_DO_LIMITE');
      // Sem redução programada a escolha ficaria gravada e invisível; a lista vazia só limpa a anterior.
      if (escolhidos.length && !reducaoProgramada) throw new EscolhaVinculosAtivosException('ESCOLHA_SEM_REDUCAO_PROGRAMADA');
      await tx.escolhaVinculoAtivo.deleteMany({ where: { personalId: userId } });
      await tx.escolhaVinculoAtivo.createMany({ data: escolhidos.map((vinculoId) => ({ vinculoId, personalId: userId })) });
      return this.ler(tx, userId);
    }, { isolationLevel: 'ReadCommitted' });
  }

  /**
   * Varredura periódica: o limite que sobe sem evento da assinatura nem movimento na fila (ajuste
   * do cadastro, por exemplo) também reativa os vínculos em consulta. Avança um cursor por conta e
   * recomeça ao chegar ao fim, para uma conta que falha sempre não segurar as demais.
   */
  async reativarPendentes(): Promise<void> {
    const contas = await contasComReativacaoPendente(this.prisma, { aposUserId: this.cursorVarredura, limite: CONTAS_POR_VARREDURA });
    if (!contas.length) { this.cursorVarredura = ''; return; }
    for (const userId of contas) {
      this.cursorVarredura = userId;
      try {
        await reativarVinculosEmConsulta(this.prisma, userId);
      } catch (erro) {
        this.logger.error(`Falha ao reativar os vínculos em consulta da conta ${userId}; a próxima varredura tentará de novo.`, erro);
      }
    }
  }

  private async ler(db: Leitor, userId: string): Promise<ConsultaReducaoCapacidade> {
    const conta = await lerCapacidadeDaConta(db, userId);
    if (!conta) {
      return { limiteAlunosAtivos: null, limiteFuturo: null, reducaoEm: null, vinculosAtivos: 0, vinculosEmConsulta: 0, vinculos: [] };
    }
    const { limiteFuturo, reducaoEm } = capacidadeFutura(conta);
    const vinculos = await db.$queryRaw<VinculoLido[]>`
      SELECT v.id, u.name AS nome, v.iniciado_em AS "iniciadoEm",
        q.vinculo_id IS NOT NULL AS "emConsulta", e.vinculo_id IS NOT NULL AS escolhido,
        row_number() OVER (ORDER BY ${ORDEM_DE_PERMANENCIA}) <= ${limiteFuturo}::int AS "ativoNoLimiteFuturo"
      FROM vinculos_acompanhamento v
      JOIN users u ON u.id = v.aluno_id
      LEFT JOIN vinculos_em_consulta q ON q.vinculo_id = v.id
      LEFT JOIN escolhas_vinculos_ativos e ON e.vinculo_id = v.id
      WHERE v.personal_id = ${userId} AND v.encerrado_em IS NULL
      ORDER BY v.iniciado_em, v.id`;
    const vinculosEmConsulta = vinculos.filter(({ emConsulta }) => emConsulta).length;
    return {
      limiteAlunosAtivos: conta.limite,
      limiteFuturo,
      reducaoEm: reducaoEm?.toISOString() ?? null,
      vinculosAtivos: vinculos.length - vinculosEmConsulta,
      vinculosEmConsulta,
      vinculos: vinculos.map((vinculo) => ({ ...vinculo, iniciadoEm: vinculo.iniciadoEm.toISOString() })),
    };
  }
}
