import type { Avaliacao, PapelNoVinculo, SalvarAvaliacao } from '@academia/contracts';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Avaliacao as LinhaAvaliacao, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

const isolamento = { isolationLevel: 'ReadCommitted' } as const;
const ordem = [{ data: 'desc' }, { id: 'asc' }] satisfies Prisma.AvaliacaoOrderByWithRelationInput[];

function registro(linha: LinhaAvaliacao): Avaliacao {
  return {
    id: linha.id,
    vinculoId: linha.vinculoId,
    data: linha.data.toISOString().slice(0, 10),
    objetivos: linha.objetivos ?? undefined,
    experiencia: linha.experiencia ?? undefined,
    limitacoes: linha.limitacoes ?? undefined,
    observacoes: linha.observacoes ?? undefined,
    pesoKg: linha.pesoKg ?? undefined,
    alturaCm: linha.alturaCm ?? undefined,
    circunferencias: linha.circunferencias as unknown as SalvarAvaliacao['circunferencias'],
    testes: linha.testes as unknown as SalvarAvaliacao['testes'],
    publicadaEm: linha.publicadaEm?.toISOString() ?? null,
  };
}

function camposRascunho(dados: SalvarAvaliacao) {
  return {
    data: new Date(dados.data),
    objetivos: dados.objetivos ?? null,
    experiencia: dados.experiencia ?? null,
    limitacoes: dados.limitacoes ?? null,
    observacoes: dados.observacoes ?? null,
    pesoKg: dados.pesoKg ?? null,
    alturaCm: dados.alturaCm ?? null,
    circunferencias: (dados.circunferencias ?? []).map(({ nome, valorCm }) => ({ nome, valorCm })),
    testes: (dados.testes ?? []).map(({ nome, resultado, unidade }) => ({ nome, resultado, unidade })),
  };
}

async function obter(tx: Prisma.TransactionClient, vinculoId: string, id: string) {
  const avaliacao = await tx.avaliacao.findUnique({ where: { id, vinculoId } });
  if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
  return registro(avaliacao);
}

@Injectable()
export class AvaliacoesService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  async listar(contaId: string, vinculoId: string, papel: PapelNoVinculo): Promise<Avaliacao[]> {
    if (papel === 'aluno') {
      const vinculo = await this.prisma.vinculoAcompanhamento.findUnique({
        where: { id: vinculoId, alunoId: contaId },
        select: { avaliacoes: { where: { publicadaEm: { not: null } }, orderBy: ordem } },
      });
      if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      return vinculo.avaliacoes.map(registro);
    }
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      const avaliacoes = await tx.avaliacao.findMany({ where: { vinculoId }, orderBy: ordem });
      return avaliacoes.map(registro);
    }, isolamento);
  }

  salvar(contaId: string, vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      const campos = camposRascunho(dados);
      const insercao = await tx.avaliacao.createMany({ data: { id, vinculoId, ...campos }, skipDuplicates: true });
      if (!insercao.count) {
        await tx.avaliacao.updateMany({ where: { id, vinculoId, publicadaEm: null }, data: campos });
      }
      const avaliacao = await obter(tx, vinculoId, id);
      if (avaliacao.publicadaEm) throw new ConflictException('A avaliação já foi publicada.');
      return avaliacao;
    }, isolamento);
  }

  publicar(contaId: string, vinculoId: string, id: string): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      await tx.avaliacao.updateMany({ where: { id, vinculoId, publicadaEm: null }, data: { publicadaEm: new Date() } });
      return obter(tx, vinculoId, id);
    }, isolamento);
  }
}
