import type { EvolucaoDeCarga, ResumoDoAcompanhamento, UltimaSessaoDoAcompanhamento } from '@academia/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { propostaMaisRecente, respostaDaProposta } from './propostas-plano.service';

const sessaoParaResumo = {
  id: true,
  concluidaEm: true,
  ficha: {
    select: {
      nome: true,
      exercicios: { orderBy: { ordem: 'asc' }, select: { exercicioId: true, nome: true } },
    },
  },
  registros: { where: { cargaKg: { not: null } }, select: { exercicioId: true, cargaKg: true } },
} satisfies Prisma.SessaoPrescritaSelect;

type SessaoParaResumo = Prisma.SessaoPrescritaGetPayload<{ select: typeof sessaoParaResumo }>;

@Injectable()
export class ResumoAcompanhamentoService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  consultar(personalId: string, vinculoId: string): Promise<ResumoDoAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const proposta = await tx.propostaPlanoSemanal.findFirst({
        where: { vinculoId, substituiPrescricaoId: null }, orderBy: propostaMaisRecente,
      });
      const sessoes = await tx.sessaoPrescrita.findMany({
        where: { concluidaEm: { not: null }, ficha: { prescricao: { vinculoId } } },
        orderBy: [{ concluidaEm: 'asc' }, { iniciadaEm: 'asc' }, { id: 'asc' }],
        select: sessaoParaResumo,
      });
      return {
        treinosPrevistos: proposta ? respostaDaProposta(proposta).dias.filter((dia) => dia.prescricaoId !== null).length : null,
        treinosRealizados: sessoes.length,
        ...resumirSessoes(sessoes),
      };
    }, { isolationLevel: 'ReadCommitted' });
  }
}

function resumirSessoes(sessoes: SessaoParaResumo[]) {
  const evolucao = new Map<string, EvolucaoDeCarga>();
  let ultimaSessao: UltimaSessaoDoAcompanhamento | null = null;

  for (const { id, concluidaEm, ficha, registros } of sessoes) {
    if (concluidaEm === null) continue;
    const data = concluidaEm.toISOString();
    ultimaSessao = { id, nomeFicha: ficha.nome, concluidaEm: data };
    const cargas = cargasMaximas(registros);

    for (const { exercicioId, nome } of ficha.exercicios) {
      const cargaMaximaKg = cargas.get(exercicioId);
      if (cargaMaximaKg === undefined) continue;
      const serie = evolucao.get(exercicioId) ?? { exercicioId, nome, cargas: [] };
      serie.nome = nome;
      serie.cargas.push({ sessaoId: id, concluidaEm: data, cargaMaximaKg });
      evolucao.set(exercicioId, serie);
    }
  }

  return { ultimaSessao, evolucao: [...evolucao.values()] };
}

function cargasMaximas(registros: SessaoParaResumo['registros']) {
  const cargas = new Map<string, number>();
  for (const { exercicioId, cargaKg } of registros) {
    if (cargaKg !== null) cargas.set(exercicioId, Math.max(cargas.get(exercicioId) ?? cargaKg, cargaKg));
  }
  return cargas;
}
