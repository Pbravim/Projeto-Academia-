import { isDeepStrictEqual } from 'node:util';

import type { AtualizarPrescricao, DadosDaFicha, PublicarPrescricao } from '@academia/contracts';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { bloquearFichaDoAluno, bloquearFichaDoVinculo } from './prescricao-bloqueios';
import { exercicioDoCatalogo, filtroCatalogoPrescricao, selecaoCatalogo, tipoPrescrito } from './prescricao-catalogo';
import { dadosDaVersao, mesmosDados } from './prescricao-dados';
import { detalhesPorExercicio, exerciciosDaVersao } from './prescricao-exercicios';
import { alunoDaPrescricao, comFicha, type FichaGravada, fichaRecebida, identidadeAluno } from './prescricao-leitura';
import { type ConteudoFicha, recomendacaoCompativel, recomendacoesPorExercicio } from './prescricao-recomendacoes';

/** A ficha não está mais na versão esperada, ou foi retirada. */
export class FichaMudouError extends Error {}

@Injectable()
export class PrescricoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly piloto: PilotoProfissionalService,
    private readonly vinculos: VinculoAcompanhamentoPolicy,
  ) {}

  async catalogo(personalId: string, busca: string) {
    const exercicios = await this.prisma.exercise.findMany({
      where: { ...filtroCatalogoPrescricao(personalId), name: { contains: busca.trim(), mode: 'insensitive' } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: selecaoCatalogo,
      take: 30,
    });
    return exercicios.map(exercicioDoCatalogo);
  }

  async vinculosPublicaveis(personalId: string) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.piloto.podeAtender(personalId, tx))) return [];
      const vinculos = await tx.vinculoAcompanhamento.findMany({
        where: { personalId, encerradoEm: null },
        select: { id: true, aluno: alunoDaPrescricao, emConsulta: { select: { vinculoId: true } } },
        orderBy: [{ iniciadoEm: 'desc' }, { id: 'asc' }],
      });
      // O vínculo em consulta pela redução (#111) segue na lista, marcado: publicar para ele é recusado.
      return vinculos.map(({ id, aluno, emConsulta }: (typeof vinculos)[number] & { emConsulta?: unknown[] }) => ({
        id, aluno: identidadeAluno(aluno), emailAluno: aluno.email, ...(emConsulta?.length ? { emConsulta: true as const } : {}),
      }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async recebidas(alunoId: string) {
    return this.listar(this.prisma, { alunoId });
  }

  async doVinculo(personalId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, id, 'consulta');
      return this.listar(tx, { id });
    }, { isolationLevel: 'ReadCommitted' });
  }

  async consultar(contaId: string, id: string) {
    return this.comLeitura(contaId, id, async (tx) => fichaRecebida(await versaoAtual(tx, id)));
  }

  comLeitura<T>(contaId: string, id: string, ler: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const prescricao = await tx.prescricao.findUnique({
        where: { id, vinculo: { OR: [{ alunoId: contaId }, { personalId: contaId }] } },
        select: { vinculoId: true, vinculo: { select: { alunoId: true } } },
      });
      if (!prescricao) throw new NotFoundException('Prescrição não encontrada.');
      if (prescricao.vinculo.alunoId !== contaId) {
        try {
          await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, prescricao.vinculoId, 'consulta');
        } catch (erro) {
          if (erro instanceof ForbiddenException || erro instanceof NotFoundException) {
            throw new NotFoundException('Prescrição não encontrada.');
          }
          throw erro;
        }
      }
      return ler(tx);
    }, { isolationLevel: 'ReadCommitted' });
  }

  async publicar(personalId: string, dados: PublicarPrescricao) {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, dados.vinculoId, 'atendimento');
      const { nome } = await tx.cadastroProfissional.findUniqueOrThrow({ where: { userId: personalId }, select: { nome: true } });
      const criada = await tx.prescricao.createMany({
        data: { id: dados.id, vinculoId: dados.vinculoId, nomeAutor: nome }, skipDuplicates: true,
      });
      const ficha = criada.count === 1
        ? await this.publicarVersao(tx, personalId, dados.id, 1, dados)
        : await this.repetirPublicacao(tx, dados);
      return fichaRecebida(ficha);
    }, { isolationLevel: 'ReadCommitted' });
  }

  async atualizar(personalId: string, id: string, dados: AtualizarPrescricao) {
    return this.comFichaDoPersonal(personalId, id, async (tx, ficha) => {
      const atual = await versaoAtual(tx, id);
      if (atual.numero !== dados.versaoBase) {
        const repetida = await tx.versaoPrescricao.findUnique({
          where: { prescricaoId_numero: { prescricaoId: id, numero: dados.versaoBase + 1 } }, include: comFicha,
        });
        if (repetida && mesmoConteudo(repetida, dados)) return fichaRecebida(repetida);
        throw new ConflictException('A ficha mudou. Atualize a lista antes de publicar outra versão.');
      }
      if (ficha.retiradaEm) throw new ConflictException('A ficha foi retirada.');
      return fichaRecebida(await this.publicarVersao(tx, personalId, id, atual.numero + 1, dados, atual));
    });
  }

  /**
   * Publica a próxima versão de uma ficha DENTRO da transação de quem chama, a partir do conteúdo
   * vigente lido com a ficha travada (Avaliação de treino com IA, #136: a alteração aprovada e o
   * registro da decisão são gravados juntos). Aplica o mesmo gate e as mesmas regras de `atualizar`,
   * e a versão é do personal, como qualquer outra. Diferente de `atualizar`, não há repetição
   * idempotente: ficha em outra versão, ou retirada, é sempre `FichaMudouError`.
   */
  async publicarVersaoNaTransacao(
    tx: Prisma.TransactionClient, personalId: string, id: string, versaoBase: number,
    alterar: (vigente: ReturnType<typeof fichaRecebida>) => ConteudoFicha,
  ) {
    const prescricao = await tx.prescricao.findUnique({ where: { id, vinculo: { personalId } }, select: { vinculoId: true } });
    if (!prescricao) throw new NotFoundException('Prescrição não encontrada.');
    await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, prescricao.vinculoId, 'atendimento');
    const ficha = await bloquearFichaDoVinculo(tx, id, prescricao.vinculoId);
    const atual = await versaoAtual(tx, id);
    if (atual.numero !== versaoBase || ficha.retiradaEm) throw new FichaMudouError();
    return fichaRecebida(await this.publicarVersao(tx, personalId, id, atual.numero + 1, alterar(fichaRecebida(atual)), atual));
  }

  async retirar(personalId: string, id: string) {
    return this.comFichaDoPersonal(personalId, id, async (tx, ficha) => {
      if (!ficha.retiradaEm) {
        await tx.prescricao.update({ where: { id }, data: { retiradaEm: new Date(), estadoRev: { increment: 1 } } });
      }
      return fichaRecebida(await versaoAtual(tx, id));
    });
  }

  async arquivar(alunoId: string, id: string, arquivada: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const ficha = await bloquearFichaDoAluno(tx, alunoId, id);
      if (ficha.retiradaEm && !arquivada) throw new ConflictException('A ficha foi retirada.');
      if (ficha.arquivada !== arquivada) {
        await tx.prescricao.update({ where: { id }, data: { arquivada, estadoRev: { increment: 1 } } });
      }
      return fichaRecebida(await versaoAtual(tx, id));
    }, { isolationLevel: 'ReadCommitted' });
  }

  private comFichaDoPersonal<T>(personalId: string, id: string, operar: (
    tx: Prisma.TransactionClient, ficha: Awaited<ReturnType<typeof bloquearFichaDoVinculo>>,
  ) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      const prescricao = await tx.prescricao.findUnique({ where: { id, vinculo: { personalId } }, select: { vinculoId: true } });
      if (!prescricao) throw new NotFoundException('Prescrição não encontrada.');
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, prescricao.vinculoId, 'atendimento');
      return operar(tx, await bloquearFichaDoVinculo(tx, id, prescricao.vinculoId));
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async listar(db: Prisma.TransactionClient, vinculo: Prisma.VinculoAcompanhamentoWhereInput) {
    const prescricoes = await db.prescricao.findMany({
      where: { vinculo },
      select: { versoes: { orderBy: { numero: 'desc' }, take: 1, include: comFicha } },
    });
    return prescricoes.flatMap(({ versoes }) => versoes.map((ficha) => fichaRecebida(ficha)))
      .sort((a, b) => b.publicadaEm.localeCompare(a.publicadaEm) || a.id.localeCompare(b.id));
  }

  private async publicarVersao(tx: Prisma.TransactionClient, personalId: string, prescricaoId: string, numero: number,
    dados: ConteudoFicha, anterior?: FichaGravada): Promise<FichaGravada> {
    const exercicios = await exerciciosDaVersao(tx, personalId, dados, anterior);
    return tx.versaoPrescricao.create({
      data: { prescricaoId, numero, nome: dados.nome, ...dadosDaVersao(dados, anterior), exercicios: { create: exercicios } },
      include: comFicha,
    });
  }

  private async repetirPublicacao(tx: Prisma.TransactionClient, dados: PublicarPrescricao): Promise<FichaGravada> {
    const ficha = await tx.versaoPrescricao.findFirst({
      where: { prescricaoId: dados.id, numero: 1, prescricao: { vinculoId: dados.vinculoId } }, include: comFicha,
    });
    // Na primeira versão não há valor mantido: campo ausente é campo sem valor.
    if (!ficha || !mesmoConteudo(ficha, { ...dados, ...semOmitidos(dados) })) {
      throw new ConflictException('Use um novo identificador para publicar outra ficha.');
    }
    return ficha;
  }
}

const semOmitidos = ({ objetivo = null, vigenciaInicio = null, vigenciaFim = null }: DadosDaFicha) => ({ objetivo, vigenciaInicio, vigenciaFim });

function mesmoConteudo(ficha: FichaGravada, dados: ConteudoFicha) {
  const recomendacoes = recomendacoesPorExercicio(dados);
  const detalhes = detalhesPorExercicio(dados);
  return ficha.nome === dados.nome && mesmosDados(ficha, dados) && ficha.exercicios.length === dados.exercicioIds.length &&
    ficha.exercicios.every((exercicio, ordem) => {
      const detalhe = detalhes.get(exercicio.exercicioId);
      return exercicio.exercicioId === dados.exercicioIds[ordem] &&
        (exercicio.instrucoes ?? undefined) === detalhe?.instrucoes &&
        (!detalhe?.midiaId || exercicio.midiaId === detalhe.midiaId) &&
        isDeepStrictEqual(exercicio.recomendacao ?? undefined,
          recomendacaoCompativel(tipoPrescrito(exercicio.tipo), recomendacoes.get(exercicio.exercicioId)));
    });
}

async function versaoAtual(tx: Prisma.TransactionClient, prescricaoId: string) {
  const ficha = await tx.versaoPrescricao.findFirst({ where: { prescricaoId }, orderBy: { numero: 'desc' }, include: comFicha });
  if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
  return ficha;
}
