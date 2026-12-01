import type { IniciarSessaoPrescrita, RegistroExercicioPrescrito, SincronizarSessaoPrescrita } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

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
    return this.prescricoes.comLeitura(contaId, prescricaoId, async (tx) => {
      const sessoes = await tx.sessaoPrescrita.findMany({
        where: { prescricaoId },
        orderBy: [{ iniciadaEm: 'desc' }, { id: 'asc' }],
        include: comSessao,
      });
      return sessoes.map(sessaoRecebida);
    });
  }

  async iniciar(alunoId: string, prescricaoId: string, { id, versao, iniciadaEm }: IniciarSessaoPrescrita) {
    return this.prisma.$transaction(async (tx) => {
      await bloquearFichaDoAluno(tx, alunoId, prescricaoId);
      const sessao = await tx.sessaoPrescrita.findFirst({
        where: { prescricaoId, OR: [{ id }, { concluidaEm: null }] },
        orderBy: [{ concluidaEm: { sort: 'desc', nulls: 'last' } }, { iniciadaEm: 'desc' }],
        include: comSessao,
      });
      if (sessao?.id === id) {
        conferirInicio(sessao, versao, iniciadaEm);
        return sessaoRecebida(sessao);
      }
      if (sessao) throw new ConflictException('Já existe uma sessão em andamento para esta ficha.');
      return sessaoRecebida(await criarSessao(tx, prescricaoId, { id, versao, iniciadaEm }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async sincronizar(alunoId: string, prescricaoId: string, dados: SincronizarSessaoPrescrita) {
    const { id, versao, iniciadaEm, registros } = dados;
    const fim = new Date(dados.concluidaEm);
    if (fim < new Date(iniciadaEm)) throw new BadRequestException('A conclusão precede o início da sessão.');
    return this.prisma.$transaction(async (tx) => {
      await bloquearFichaDoAluno(tx, alunoId, prescricaoId);
      const [existente] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM sessoes_prescritas WHERE id = ${id} AND prescricao_id = ${prescricaoId} FOR NO KEY UPDATE`;
      const sessao = existente
        ? await tx.sessaoPrescrita.findUniqueOrThrow({ where: { id }, include: comSessao })
        : await criarSessao(tx, prescricaoId, dados);
      conferirInicio(sessao, versao, iniciadaEm);
      return concluirSessao(tx, sessao, registros, fim);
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
      return concluirSessao(tx, sessao, registros);
    }, { isolationLevel: 'ReadCommitted' });
  }
}

async function bloquearFichaDoAluno(tx: Prisma.TransactionClient, alunoId: string, prescricaoId: string) {
  const [ficha] = await tx.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM prescricoes p JOIN vinculos_acompanhamento v ON p.vinculo_id = v.id
    WHERE p.id = ${prescricaoId} AND v.aluno_id = ${alunoId} FOR NO KEY UPDATE OF p`;
  if (!ficha) throw new NotFoundException('Prescrição não encontrada.');
}

async function criarSessao(tx: Prisma.TransactionClient, prescricaoId: string, dados: IniciarSessaoPrescrita) {
  const versao = await tx.versaoPrescricao.findFirst({
    where: { prescricaoId, numero: dados.versao }, orderBy: { numero: 'desc' }, select: { numero: true },
  });
  if (!versao) throw new NotFoundException('Versão da prescrição não encontrada.');
  const criada = await tx.sessaoPrescrita.createMany({
    data: { id: dados.id, prescricaoId, versao: versao.numero, iniciadaEm: dados.iniciadaEm ? new Date(dados.iniciadaEm) : undefined },
    skipDuplicates: true,
  });
  if (!criada.count) throw new ConflictException('Use um novo identificador para iniciar a sessão.');
  return tx.sessaoPrescrita.findUniqueOrThrow({ where: { id: dados.id }, include: comSessao });
}

function conferirInicio(sessao: Sessao, versao?: number, iniciadaEm?: string) {
  if ((versao !== undefined && versao !== sessao.versao) ||
      (iniciadaEm !== undefined && Date.parse(iniciadaEm) !== sessao.iniciadaEm.getTime())) {
    throw new ConflictException('O início informado difere da sessão registrada.');
  }
}

async function concluirSessao(tx: Prisma.TransactionClient, sessao: Sessao, registros: RegistroExercicioPrescrito[], fim?: Date) {
  const dados = normalizarRegistros(sessao, registros);
  if (sessao.concluidaEm) {
    if (!mesmosRegistros(sessao, dados) || (fim && fim.getTime() !== sessao.concluidaEm.getTime())) {
      throw new ConflictException('A sessão já foi registrada.');
    }
    return sessaoRecebida(sessao);
  }
  return sessaoRecebida(await tx.sessaoPrescrita.update({
    where: { id: sessao.id },
    data: { concluidaEm: fim ?? new Date(), registros: { create: dados } },
    include: comSessao,
  }));
}

function mesmosRegistros(sessao: Sessao, dados: ReturnType<typeof normalizarRegistros>): boolean {
  const salvos = new Map(sessao.registros.map((registro) => [registro.ordem, registro]));
  return salvos.size === dados.length && dados.every((registro) => {
    const salvo = salvos.get(registro.ordem);
    return salvo && salvo.exercicioId === registro.exercicioId && salvo.repeticoes === registro.repeticoes &&
      salvo.cargaKg === registro.cargaKg && salvo.duracaoSegundos === registro.duracaoSegundos;
  });
}
