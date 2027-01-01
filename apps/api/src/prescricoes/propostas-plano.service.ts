import type { DiaDaSemana, DiaPlanoAplicado, DiaPlanoConectado, EnviarPropostaPlanoSemanal, PropostaPlanoSemanalRecebida } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type PropostaPlanoSemanal } from '@prisma/client';

import { exigirAcompanhamentoAtivoParaAluno } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

export const propostaMaisRecente = [{ enviadaEm: 'desc' }, { id: 'desc' }] satisfies Prisma.PropostaPlanoSemanalOrderByWithRelationInput[];
const nomeFicha = { versoes: { orderBy: { numero: 'desc' }, take: 1, select: { nome: true } } } satisfies Prisma.PrescricaoSelect;
type DiaSalvo = DiaPlanoConectado & { estadoRev?: number };

@Injectable()
export class PropostasPlanoService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  enviar(personalId: string, dados: EnviarPropostaPlanoSemanal) {
    return this.prisma.$transaction(async (tx) => {
      const { id, vinculoId, substituiPrescricaoId } = dados;
      const diaSubstituicao = validarDias(dados);
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'atendimento');
      const existente = await tx.propostaPlanoSemanal.findUnique({ where: { id } });
      if (existente) return repetirProposta(existente, dados);

      const dias = await prepararDias(tx, dados);
      const cadastro = await tx.cadastroProfissional.findUniqueOrThrow({ where: { userId: personalId }, select: { nome: true } });
      await tx.propostaPlanoSemanal.createMany({
        data: { id, vinculoId, nomePersonal: cadastro.nome, dias, substituiPrescricaoId, diaSubstituicao }, skipDuplicates: true,
      });
      const proposta = await tx.propostaPlanoSemanal.findUniqueOrThrow({ where: { id } });
      return repetirProposta(proposta, dados);
    });
  }

  async recebidas(alunoId: string, substituicoes = false) {
    const propostas = await this.prisma.propostaPlanoSemanal.findMany({
      where: { vinculo: { alunoId, encerradoEm: null }, substituiPrescricaoId: substituicoes ? { not: null } : null },
      distinct: ['vinculoId', 'substituiPrescricaoId', 'diaSubstituicao'], orderBy: propostaMaisRecente,
    });
    return propostas.map(respostaDaProposta)
      .sort((a, b) => b.enviadaEm.localeCompare(a.enviadaEm) || a.id.localeCompare(b.id));
  }

  aplicarDia(alunoId: string, propostaId: string, dia: DiaDaSemana): Promise<DiaPlanoAplicado> {
    return this.prisma.$transaction(async (tx) => {
      const [vinculo] = await tx.$queryRaw<{ id: string }[]>`
        SELECT v.id FROM vinculos_acompanhamento v JOIN propostas_plano_semanal p ON p.vinculo_id = v.id
        WHERE p.id = ${propostaId} AND v.aluno_id = ${alunoId} AND v.encerrado_em IS NULL FOR SHARE OF v`;
      if (!vinculo) throw new NotFoundException('Proposta não encontrada.');
      await exigirAcompanhamentoAtivoParaAluno(tx, vinculo.id);
      const { substituiPrescricaoId, diaSubstituicao } = await tx.propostaPlanoSemanal.findUniqueOrThrow({ where: { id: propostaId } });
      const ultima = await tx.propostaPlanoSemanal.findFirstOrThrow({
        where: { vinculoId: vinculo.id, substituiPrescricaoId, diaSubstituicao }, orderBy: propostaMaisRecente,
      });
      if (ultima.id !== propostaId) throw new ConflictException('O personal enviou outra proposta. Atualize a lista.');
      const diaProposto = diasSalvos(ultima).find((item) => item.dia === dia);
      if (!diaProposto) throw new NotFoundException('Dia não encontrado.');
      return aplicarFicha(tx, vinculo.id, diaProposto, substituiPrescricaoId);
    });
  }
}

function diasSalvos(proposta: PropostaPlanoSemanal): DiaSalvo[] {
  return proposta.dias as unknown as DiaSalvo[];
}

export function respostaDaProposta(proposta: PropostaPlanoSemanal): PropostaPlanoSemanalRecebida {
  const { id, vinculoId, nomePersonal, enviadaEm, substituiPrescricaoId } = proposta;
  return { id, vinculoId, nomePersonal, enviadaEm: enviadaEm.toISOString(),
    ...(substituiPrescricaoId ? { substituiPrescricaoId } : {}),
    dias: diasSalvos(proposta).map(({ dia, prescricaoId, nome }) => ({ dia, prescricaoId, nome })),
  };
}

function repetirProposta(proposta: PropostaPlanoSemanal, dados: EnviarPropostaPlanoSemanal) {
  const resposta = respostaDaProposta(proposta);
  const dias = new Map(resposta.dias.map(({ dia, prescricaoId }) => [dia, prescricaoId]));
  if (proposta.vinculoId !== dados.vinculoId || resposta.substituiPrescricaoId !== dados.substituiPrescricaoId ||
      dias.size !== dados.dias.length || !dados.dias.every(({ dia, prescricaoId }) => dias.get(dia) === prescricaoId)) {
    throw new ConflictException('Use um novo identificador para enviar outra proposta.');
  }
  return resposta;
}

function validarDias({ dias, substituiPrescricaoId }: EnviarPropostaPlanoSemanal) {
  if (!substituiPrescricaoId && dias.length === 7) return null;
  if (substituiPrescricaoId && dias.length === 1 && dias[0].prescricaoId && dias[0].prescricaoId !== substituiPrescricaoId) return dias[0].dia;
  throw new BadRequestException('Envie sete dias para o plano ou uma ficha substituta para um dia.');
}

async function bloquearFichas(tx: Prisma.TransactionClient, vinculoId: string, ids: string[]) {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM prescricoes WHERE vinculo_id = ${vinculoId}
    AND id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
}

async function prepararDias(tx: Prisma.TransactionClient, { vinculoId, dias, substituiPrescricaoId }: EnviarPropostaPlanoSemanal) {
  const ids = dias.flatMap(({ prescricaoId }) => prescricaoId ? [prescricaoId] : []);
  await bloquearFichas(tx, vinculoId, substituiPrescricaoId ? [...ids, substituiPrescricaoId] : ids);
  if (substituiPrescricaoId) {
    const original = await tx.prescricao.findFirst({
      where: { id: substituiPrescricaoId, vinculoId, OR: [{ arquivada: true }, { retiradaEm: { not: null } }] }, select: { id: true },
    });
    if (!original) throw new BadRequestException('Escolha uma ficha indisponível deste vínculo.');
  }
  const fichas = ids.length ? await tx.prescricao.findMany({
    where: { id: { in: ids }, vinculoId, arquivada: false, retiradaEm: null }, select: { id: true, estadoRev: true, ...nomeFicha },
  }) : [];
  const porId = new Map(fichas.map((ficha) => [ficha.id, ficha]));
  return dias.map(({ dia, prescricaoId }) => {
    if (!prescricaoId) return { dia, prescricaoId, nome: null };
    const ficha = porId.get(prescricaoId);
    const nome = ficha?.versoes[0]?.nome;
    if (!ficha || !nome) throw new BadRequestException('Use fichas disponíveis deste vínculo.');
    return { dia, prescricaoId, nome, estadoRev: ficha.estadoRev };
  });
}

async function aplicarFicha(tx: Prisma.TransactionClient, vinculoId: string, dia: DiaSalvo, substituiPrescricaoId: string | null) {
  const { prescricaoId } = dia;
  if (!prescricaoId) return dia;
  await bloquearFichas(tx, vinculoId, [prescricaoId]);
  const ficha = await tx.prescricao.findFirst({
    where: { id: prescricaoId, vinculoId, arquivada: false, retiradaEm: null }, select: { estadoRev: true, ...nomeFicha },
  });
  const nome = ficha?.versoes[0]?.nome;
  if (!ficha || !nome || ficha.estadoRev !== (dia.estadoRev ?? 0)) {
    throw new ConflictException('A ficha está indisponível para aplicar ao plano.');
  }
  return { dia: dia.dia, prescricaoId, nome,
    ...(ficha.estadoRev ? { estadoRev: ficha.estadoRev } : {}),
    ...(substituiPrescricaoId ? { substituiPrescricaoId } : {}),
  };
}
