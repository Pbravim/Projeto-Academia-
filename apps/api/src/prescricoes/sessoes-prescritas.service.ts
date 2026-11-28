import type { RegistroExercicioPrescrito } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { comSessao, type Sessao, sessaoRecebida } from './prescricao-leitura';
import { PrescricoesService } from './prescricoes.service';

function normalizarRegistros(sessao: Sessao, registros: RegistroExercicioPrescrito[]) {
  const exercicios = new Map(sessao.ficha.exercicios.map((item) => [item.exercicioId, item.tipo]));
  return registros.map((registro, ordem) => {
    const tipo = exercicios.get(registro.exercicioId);
    if (!tipo || !registroValido(registro, tipo)) {
      throw new BadRequestException('Confira os registros dos exercícios da ficha iniciada.');
    }
    return {
      exercicioId: registro.exercicioId, ordem,
      repeticoes: registro.repeticoes ?? null,
      cargaKg: registro.cargaKg ?? null,
      duracaoSegundos: registro.duracaoSegundos ?? null,
    };
  });
}

function registroValido(registro: RegistroExercicioPrescrito, tipo: string): boolean {
  if (tipo === 'cardio' || tipo === 'hold') {
    return registro.duracaoSegundos !== undefined && registro.repeticoes === undefined && registro.cargaKg === undefined;
  }
  return registro.repeticoes !== undefined && registro.duracaoSegundos === undefined &&
    (tipo === 'reps_load' || registro.cargaKg === undefined);
}

@Injectable()
export class SessoesPrescritasService {
  constructor(private readonly prisma: PrismaService, private readonly prescricoes: PrescricoesService) {}

  async listar(contaId: string, prescricaoId: string) {
    const filtro = await this.prescricoes.filtroLeitura(contaId);
    const ficha = await this.prisma.prescricao.findFirst({
      where: { id: prescricaoId, vinculo: filtro },
      select: {
        versoes: { select: { sessoes: { include: comSessao } } },
      },
    });
    if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
    return ficha.versoes.flatMap(({ sessoes }) => sessoes)
      .sort((a, b) => b.iniciadaEm.getTime() - a.iniciadaEm.getTime() || a.id.localeCompare(b.id))
      .map(sessaoRecebida);
  }

  async iniciar(alunoId: string, prescricaoId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      // Serializa inícios e permite que uma futura publicação bloqueie a mesma ficha.
      const [ficha] = await tx.$queryRaw<{ id: string }[]>`
        SELECT p.id FROM prescricoes p JOIN vinculos_acompanhamento v ON p.vinculo_id = v.id
        WHERE p.id = ${prescricaoId} AND v.aluno_id = ${alunoId} FOR NO KEY UPDATE OF p`;
      if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
      const sessao = await tx.sessaoPrescrita.findFirst({
        where: { prescricaoId, OR: [{ id }, { concluidaEm: null }] },
        orderBy: [{ concluidaEm: { sort: 'desc', nulls: 'last' } }, { iniciadaEm: 'desc' }],
        include: comSessao,
      });
      if (sessao?.id === id) return sessaoRecebida(sessao);
      if (sessao) throw new ConflictException('Já existe uma sessão em andamento para esta ficha.');
      const versao = await tx.versaoPrescricao.findFirstOrThrow({
        where: { prescricaoId }, orderBy: { numero: 'desc' }, select: { numero: true },
      });
      const criada = await tx.sessaoPrescrita.createMany({
        data: { id, prescricaoId, versao: versao.numero }, skipDuplicates: true,
      });
      if (!criada.count) throw new ConflictException('Use um novo identificador para iniciar a sessão.');
      return sessaoRecebida(await tx.sessaoPrescrita.findUniqueOrThrow({ where: { id }, include: comSessao }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async concluir(alunoId: string, id: string, registros: RegistroExercicioPrescrito[]) {
    return this.prisma.$transaction(async (tx) => {
      const [linha] = await tx.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM sessoes_prescritas s JOIN prescricoes p ON s.prescricao_id = p.id
        JOIN vinculos_acompanhamento v ON p.vinculo_id = v.id
        WHERE s.id = ${id} AND v.aluno_id = ${alunoId} FOR NO KEY UPDATE OF s`;
      if (!linha) throw new NotFoundException('Sessão não encontrada.');
      const sessao = await tx.sessaoPrescrita.findUniqueOrThrow({ where: { id }, include: comSessao });
      const dados = normalizarRegistros(sessao, registros);
      if (sessao.concluidaEm) {
        if (!mesmosRegistros(sessao, dados)) throw new ConflictException('A sessão já foi registrada.');
        return sessaoRecebida(sessao);
      }
      return sessaoRecebida(await tx.sessaoPrescrita.update({
        where: { id },
        data: { concluidaEm: new Date(), registros: { create: dados } },
        include: comSessao,
      }));
    }, { isolationLevel: 'ReadCommitted' });
  }
}

function mesmosRegistros(sessao: Sessao, dados: ReturnType<typeof normalizarRegistros>): boolean {
  const salvos = new Map(sessao.registros.map((registro) => [registro.ordem, registro]));
  return salvos.size === dados.length && dados.every((registro) => {
    const salvo = salvos.get(registro.ordem);
    return salvo && salvo.exercicioId === registro.exercicioId && salvo.repeticoes === registro.repeticoes &&
      salvo.cargaKg === registro.cargaKg && salvo.duracaoSegundos === registro.duracaoSegundos;
  });
}
