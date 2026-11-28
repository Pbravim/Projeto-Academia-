import type { PublicarPrescricao } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, VinculoAcompanhamento } from '@prisma/client';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';

import { exercicioDoCatalogo, filtroCatalogoGlobal, selecaoCatalogo } from './prescricao-catalogo';
import { alunoDaPrescricao, comFicha, type Ficha, fichaRecebida, identidadeAluno } from './prescricao-leitura';

@Injectable()
export class PrescricoesService {
  constructor(private readonly prisma: PrismaService, private readonly piloto: PilotoProfissionalService) {}

  async catalogo(busca: string) {
    const exercicios = await this.prisma.exercise.findMany({
      where: { ...filtroCatalogoGlobal, name: { contains: busca.trim(), mode: 'insensitive' } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: selecaoCatalogo,
      take: 30,
    });
    return exercicios.map(exercicioDoCatalogo);
  }

  async vinculosPublicaveis(personalId: string) {
    if (!(await this.piloto.podeAtender(personalId))) return [];
    const vinculos = await this.prisma.vinculoAcompanhamento.findMany({
      where: { personalId, encerradoEm: null },
      select: { id: true, aluno: alunoDaPrescricao },
      orderBy: [{ iniciadoEm: 'desc' }, { id: 'asc' }],
    });
    return vinculos.map(({ id, aluno }) => ({ id, aluno: identidadeAluno(aluno), emailAluno: aluno.email }));
  }

  async recebidas(alunoId: string) {
    return this.listar({ alunoId });
  }

  async doVinculo(personalId: string, id: string) {
    await this.piloto.exigirAcesso(personalId);
    const where = { id, personalId, encerradoEm: null };
    if (!(await this.prisma.vinculoAcompanhamento.findFirst({ where, select: { id: true } }))) {
      throw new NotFoundException('Vínculo ativo não encontrado.');
    }
    return this.listar(where);
  }

  async consultar(contaId: string, id: string) {
    const filtro = await this.filtroLeitura(contaId);
    const ficha = await this.prisma.versaoPrescricao.findFirst({
      where: { prescricaoId: id, prescricao: { vinculo: filtro } },
      orderBy: { numero: 'desc' },
      include: comFicha,
    });
    if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
    return fichaRecebida(ficha);
  }

  async filtroLeitura(contaId: string): Promise<Prisma.VinculoAcompanhamentoWhereInput> {
    const { acessoLiberado } = await this.piloto.consultar(contaId);
    if (!acessoLiberado) return { alunoId: contaId };
    return { OR: [{ alunoId: contaId }, { personalId: contaId, encerradoEm: null }] };
  }

  async publicar(personalId: string, dados: PublicarPrescricao) {
    return this.prisma.$transaction(async (tx) => {
      await this.piloto.exigirAtendimento(personalId, tx);
      const [vinculo] = await tx.$queryRaw<Pick<VinculoAcompanhamento, 'id'>[]>`
        SELECT id FROM vinculos_acompanhamento
        WHERE id = ${dados.vinculoId} AND personal_id = ${personalId} AND encerrado_em IS NULL
        FOR SHARE`;
      if (!vinculo) throw new NotFoundException('Vínculo ativo não encontrado.');
      const criada = await tx.prescricao.createMany({
        data: { id: dados.id, vinculoId: vinculo.id }, skipDuplicates: true,
      });
      const ficha = criada.count === 1
        ? await this.publicarPrimeiraVersao(tx, dados)
        : await this.repetirPublicacao(tx, dados);
      return fichaRecebida(ficha);
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async listar(vinculo: Prisma.VinculoAcompanhamentoWhereInput) {
    const prescricoes = await this.prisma.prescricao.findMany({
      where: { vinculo },
      select: { versoes: { orderBy: { numero: 'desc' }, take: 1, include: comFicha } },
    });
    return prescricoes.flatMap(({ versoes }) => versoes.map(fichaRecebida))
      .sort((a, b) => b.publicadaEm.localeCompare(a.publicadaEm) || a.id.localeCompare(b.id));
  }

  private async publicarPrimeiraVersao(tx: Prisma.TransactionClient, dados: PublicarPrescricao): Promise<Ficha> {
    const catalogo = await tx.exercise.findMany({
      where: { ...filtroCatalogoGlobal, id: { in: dados.exercicioIds } }, select: selecaoCatalogo,
    });
    const porId = new Map(catalogo.map((exercicio) => [exercicio.id, exercicioDoCatalogo(exercicio)]));
    const exercicios = dados.exercicioIds.map((id, ordem) => {
      const exercicio = porId.get(id);
      if (!exercicio) throw new BadRequestException('Selecione exercícios disponíveis no catálogo global.');
      return { exercicioId: id, ordem, nome: exercicio.nome, tipo: exercicio.tipo };
    });
    return tx.versaoPrescricao.create({
      data: { prescricaoId: dados.id, numero: 1, nome: dados.nome, exercicios: { create: exercicios } },
      include: comFicha,
    });
  }

  private async repetirPublicacao(tx: Prisma.TransactionClient, dados: PublicarPrescricao): Promise<Ficha> {
    const ficha = await tx.versaoPrescricao.findFirst({
      where: { prescricaoId: dados.id, numero: 1, prescricao: { vinculoId: dados.vinculoId } }, include: comFicha,
    });
    if (!ficha || ficha.nome !== dados.nome ||
      ficha.exercicios.length !== dados.exercicioIds.length ||
      ficha.exercicios.some((exercicio, ordem) => exercicio.exercicioId !== dados.exercicioIds[ordem])) {
      throw new ConflictException('Use um novo identificador para publicar outra ficha.');
    }
    return ficha;
  }
}
