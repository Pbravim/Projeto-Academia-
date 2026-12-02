import type { DiaDaSemana, DiaPlanoConectado, EnviarPropostaPlanoSemanal, PropostaPlanoSemanalRecebida } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, PropostaPlanoSemanal } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

export const propostaMaisRecente = [{ enviadaEm: 'desc' }, { id: 'desc' }] satisfies Prisma.PropostaPlanoSemanalOrderByWithRelationInput[];
const nomeFicha = { versoes: { orderBy: { numero: 'desc' }, take: 1, select: { nome: true } } } satisfies Prisma.PrescricaoSelect;

@Injectable()
export class PropostasPlanoService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  enviar(personalId: string, dados: EnviarPropostaPlanoSemanal) {
    return this.prisma.$transaction(async (tx) => {
      const { id, vinculoId } = dados;
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'atendimento');
      const existente = await tx.propostaPlanoSemanal.findUnique({ where: { id } });
      if (existente) return repetirProposta(existente, dados);

      const dias = await prepararDias(tx, dados);
      const cadastro = await tx.cadastroProfissional.findUniqueOrThrow({ where: { userId: personalId }, select: { nome: true } });
      await tx.propostaPlanoSemanal.createMany({ data: { id, vinculoId, nomePersonal: cadastro.nome, dias }, skipDuplicates: true });
      const proposta = await tx.propostaPlanoSemanal.findUniqueOrThrow({ where: { id } });
      return repetirProposta(proposta, dados);
    });
  }

  async recebidas(alunoId: string) {
    const vinculos = await this.prisma.vinculoAcompanhamento.findMany({
      where: { alunoId, encerradoEm: null },
      select: { propostasPlano: { orderBy: propostaMaisRecente, take: 1 } },
    });
    return vinculos.flatMap(({ propostasPlano }) => propostasPlano.map(respostaDaProposta))
      .sort((a, b) => b.enviadaEm.localeCompare(a.enviadaEm) || a.id.localeCompare(b.id));
  }

  aplicarDia(alunoId: string, propostaId: string, dia: DiaDaSemana) {
    return this.prisma.$transaction(async (tx) => {
      const [vinculo] = await tx.$queryRaw<{ id: string }[]>`
        SELECT v.id FROM vinculos_acompanhamento v JOIN propostas_plano_semanal p ON p.vinculo_id = v.id
        WHERE p.id = ${propostaId} AND v.aluno_id = ${alunoId} AND v.encerrado_em IS NULL FOR SHARE OF v`;
      if (!vinculo) throw new NotFoundException('Proposta não encontrada.');
      const ultima = await tx.propostaPlanoSemanal.findFirstOrThrow({ where: { vinculoId: vinculo.id }, orderBy: propostaMaisRecente });
      if (ultima.id !== propostaId) throw new ConflictException('O personal enviou outra proposta. Atualize a lista.');
      const diaProposto = respostaDaProposta(ultima).dias.find((item) => item.dia === dia);
      if (!diaProposto) throw new NotFoundException('Dia não encontrado.');
      if (!diaProposto.prescricaoId) return diaProposto;
      const ficha = await tx.prescricao.findFirst({
        where: { id: diaProposto.prescricaoId, vinculoId: vinculo.id, arquivada: false, retiradaEm: null }, select: nomeFicha,
      });
      const nome = ficha?.versoes[0]?.nome;
      if (!nome) throw new ConflictException('A ficha está indisponível para aplicar ao plano.');
      return { ...diaProposto, nome };
    });
  }
}

export function respostaDaProposta({ id, vinculoId, nomePersonal, enviadaEm, dias }: PropostaPlanoSemanal): PropostaPlanoSemanalRecebida {
  return { id, vinculoId, nomePersonal, enviadaEm: enviadaEm.toISOString(), dias: dias as unknown as DiaPlanoConectado[] };
}

function repetirProposta(proposta: PropostaPlanoSemanal, dados: EnviarPropostaPlanoSemanal) {
  const resposta = respostaDaProposta(proposta);
  const dias = new Map(resposta.dias.map(({ dia, prescricaoId }) => [dia, prescricaoId]));
  if (proposta.vinculoId !== dados.vinculoId || !dados.dias.every(({ dia, prescricaoId }) => dias.get(dia) === prescricaoId)) {
    throw new ConflictException('Use um novo identificador para enviar outra proposta.');
  }
  return resposta;
}

async function prepararDias(tx: Prisma.TransactionClient, { vinculoId, dias }: EnviarPropostaPlanoSemanal) {
  const ids = dias.flatMap(({ prescricaoId }) => prescricaoId ? [prescricaoId] : []);
  const fichas = ids.length ? await tx.prescricao.findMany({
    where: { id: { in: ids }, vinculoId, arquivada: false, retiradaEm: null }, select: { id: true, ...nomeFicha },
  }) : [];
  const nomes = new Map(fichas.map(({ id, versoes }) => [id, versoes[0]?.nome]));
  return dias.map(({ dia, prescricaoId }) => {
    const nome = prescricaoId ? nomes.get(prescricaoId) : null;
    if (nome === undefined) throw new BadRequestException('Use fichas disponíveis deste vínculo.');
    return { dia, prescricaoId, nome };
  });
}
