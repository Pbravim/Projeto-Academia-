import type {
  AtualizarPlanoPrescrito, ConteudoPlanoPrescrito, PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano, PosicaoDoAlunoRecebida,
  PublicarPlanoPrescrito,
} from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import {
  conteudoGuardado, conteudoNormalizado, type FichaDoVinculo, fichasDoPlano, mesmoPlano, type PlanoGuardado, posicaoDaVersao, posicaoGuardada,
  respostaDoPlano, validarPlano, validarPosicao,
} from './plano-prescrito-conteudo';

const vigentePrimeiro = [{ versao: 'desc' }] satisfies Prisma.PlanoPrescritoOrderByWithRelationInput[];
/** Reenvio sem posição não contradiz a guardada; com posição, precisa ser a escolhida naquela versão. */
const mesmaPosicao = (plano: PlanoGuardado, pedida: PosicaoDoAlunoNoPlano | undefined) => {
  const guardada = posicaoGuardada(plano);
  return !pedida || (guardada?.desdeVersao === plano.versao && guardada.bloco === pedida.bloco && guardada.semana === pedida.semana);
};
const versaoRepetida = (falha: unknown) => falha instanceof Prisma.PrismaClientKnownRequestError && falha.code === 'P2002';

/**
 * Plano periodizado prescrito (P3): o personal publica o plano em blocos para o aluno do vínculo,
 * versionado como as fichas. O aluno só o LÊ aqui; usar o plano é decisão dele, feita no aparelho.
 */
@Injectable()
export class PlanosPrescritosService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  async publicar(personalId: string, dados: PublicarPlanoPrescrito): Promise<PlanoPrescritoRecebido> {
    validarPlano(dados);
    return this.comNovaTentativa(() => this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, dados.vinculoId, 'atendimento');
      const primeira = await tx.planoPrescrito.findUnique({ where: { id_versao: { id: dados.id, versao: 1 } } });
      if (!primeira) return this.gravar(tx, personalId, dados.id, dados.vinculoId, 1, dados);
      // Reenvio do mesmo pedido devolve o plano como está hoje; o mesmo id com outro conteúdo é outro plano.
      if (primeira.vinculoId !== dados.vinculoId || !mesmoPlano(conteudoGuardado(primeira), dados)) {
        throw new ConflictException('Use um novo identificador para publicar outro plano.');
      }
      return this.resposta(tx, await tx.planoPrescrito.findFirstOrThrow({ where: { id: dados.id }, orderBy: vigentePrimeiro }));
    }));
  }

  /**
   * Dois envios do mesmo pedido ao mesmo tempo: o que perde a corrida esbarra na chave (id, versão).
   * Uma segunda tentativa, em transação nova, já enxerga o que o outro gravou e responde como reenvio.
   */
  private async comNovaTentativa<T>(operacao: () => Promise<T>): Promise<T> {
    try {
      return await operacao();
    } catch (falha) {
      if (!versaoRepetida(falha)) throw falha;
    }
    try {
      return await operacao();
    } catch (falha) {
      if (versaoRepetida(falha)) throw new ConflictException('O plano mudou. Atualize antes de publicar outra versão.');
      throw falha;
    }
  }

  async atualizar(personalId: string, id: string, dados: AtualizarPlanoPrescrito): Promise<PlanoPrescritoRecebido> {
    validarPlano(dados);
    validarPosicao(dados.posicaoDoAluno, dados);
    return this.comNovaTentativa(() => this.prisma.$transaction(async (tx) => {
      // Plano de outro personal responde igual a plano que não existe.
      const vigente = await tx.planoPrescrito.findFirst({ where: { id, vinculo: { personalId } }, orderBy: vigentePrimeiro });
      if (!vigente) throw new NotFoundException('Plano não encontrado.');
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vigente.vinculoId, 'atendimento');
      if (dados.versaoBase === vigente.versao) {
        const posicao = posicaoDaVersao(vigente, dados, dados.posicaoDoAluno);
        return this.gravar(tx, personalId, id, vigente.vinculoId, vigente.versao + 1, dados, posicao);
      }
      // Reenvio de uma atualização que já entrou devolve o plano como está hoje.
      const seguinte = dados.versaoBase < vigente.versao
        ? await tx.planoPrescrito.findUnique({ where: { id_versao: { id, versao: dados.versaoBase + 1 } } }) : null;
      if (seguinte && mesmoPlano(conteudoGuardado(seguinte), dados) && mesmaPosicao(seguinte, dados.posicaoDoAluno)) {
        return this.resposta(tx, vigente);
      }
      throw new ConflictException('O plano mudou. Atualize antes de publicar outra versão.');
    }));
  }

  /** Planos vigentes dos vínculos ativos do aluno, do mais recente para o mais antigo. */
  recebidos(alunoId: string): Promise<PlanoPrescritoRecebido[]> {
    return this.vigentes(this.prisma, { vinculo: { alunoId, encerradoEm: null } });
  }

  publicados(personalId: string, vinculoId: string): Promise<PlanoPrescritoRecebido[]> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      return this.vigentes(tx, { vinculoId });
    });
  }

  private async vigentes(tx: Prisma.TransactionClient, where: Prisma.PlanoPrescritoWhereInput) {
    const planos = await tx.planoPrescrito.findMany({ where, distinct: ['id'], orderBy: [{ id: 'asc' }, ...vigentePrimeiro] });
    const respostas = await Promise.all(planos.map((plano) => this.resposta(tx, plano)));
    return respostas.sort((a, b) => b.publicadoEm.localeCompare(a.publicadoEm) || a.id.localeCompare(b.id));
  }

  private async gravar(
    tx: Prisma.TransactionClient, personalId: string, id: string, vinculoId: string, versao: number, dados: ConteudoPlanoPrescrito,
    posicao?: Required<PosicaoDoAlunoRecebida>,
  ) {
    const conteudo = conteudoNormalizado(dados);
    const ids = fichasDoPlano(conteudo);
    if (ids.length) {
      // Ficha arquivada ou retirada no meio da publicação não entra: a linha fica travada até o fim.
      await tx.$queryRaw`SELECT id FROM prescricoes WHERE vinculo_id = ${vinculoId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
    }
    const fichas = await this.fichas(tx, vinculoId, ids);
    if (ids.some((fichaId) => !fichas.get(fichaId)?.disponivel)) throw new BadRequestException('Use fichas disponíveis deste vínculo.');
    const { nome: nomePersonal } = await tx.cadastroProfissional.findUniqueOrThrow({ where: { userId: personalId }, select: { nome: true } });
    const plano = await tx.planoPrescrito.create({
      data: {
        id, versao, vinculoId, nomePersonal, nome: conteudo.nome, blocos: conteudo.blocos as unknown as Prisma.InputJsonValue,
        ...(posicao ? { posicaoBloco: posicao.bloco, posicaoSemana: posicao.semana, posicaoDesde: posicao.desdeVersao } : {}),
      },
    });
    return respostaDoPlano(plano, fichas);
  }

  private async resposta(tx: Prisma.TransactionClient, plano: PlanoGuardado) {
    return respostaDoPlano(plano, await this.fichas(tx, plano.vinculoId, fichasDoPlano(conteudoGuardado(plano))));
  }

  private async fichas(tx: Prisma.TransactionClient, vinculoId: string, ids: string[]): Promise<Map<string, FichaDoVinculo>> {
    const fichas = ids.length ? await tx.prescricao.findMany({
      where: { id: { in: ids }, vinculoId },
      select: { id: true, estadoRev: true, arquivada: true, retiradaEm: true, versoes: { orderBy: { numero: 'desc' }, take: 1, select: { nome: true } } },
    }) : [];
    return new Map(fichas.map(({ id, estadoRev, arquivada, retiradaEm, versoes }) =>
      [id, { id, estadoRev, nome: versoes[0]?.nome ?? null, disponivel: !arquivada && retiradaEm === null }]));
  }
}
