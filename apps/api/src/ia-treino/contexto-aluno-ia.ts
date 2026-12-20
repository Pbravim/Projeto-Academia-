import type { CircunferenciaAvaliacao, ParametrosPrescricao, TesteAvaliacao } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

import { projetarRevisaoPublicada } from '../avaliacoes/avaliacoes.service';
import { filtroCatalogoPrescricao, tipoPrescrito } from '../prescricoes/prescricao-catalogo';
import { fontesVigentes, sessoesAutorizadas } from '../vinculos-acompanhamento/compartilhamento-sessoes.service';
import type { ParDoVinculo } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import type {
  AvaliacaoDoContextoIa, ContextoAlunoIa, ExercicioDoCatalogoIa, FichaDoContextoIa, SessaoDoContextoIa,
} from './provedor-ia-treino';

/** Quanto do histórico e das avaliações vai para a IA: o recente basta e mantém o pedido pequeno. */
export const MAXIMO_SESSOES_CONTEXTO_IA = 30;
export const MAXIMO_AVALIACOES_CONTEXTO_IA = 5;

const semNulo = <T>(valor: T | null | undefined): T | undefined => valor ?? undefined;

/**
 * ÚNICO lugar que decide o que sai do banco para a IA. Lê só o que o aluno autorizou NESTE vínculo:
 * as fichas e as sessões das prescrições do próprio vínculo, as sessões que ele compartilhou
 * (período e retorno) e as avaliações publicadas no vínculo ou compartilhadas com ele. Nome, e-mail
 * e identificadores do aluno não entram; fotos e anexos nem são consultados (a seleção das
 * avaliações lista os campos um a um, sem a relação de fotos).
 *
 * Roda na transação do chamador, depois do gate do vínculo, para ler o mesmo estado que autorizou.
 */
export async function contextoDoAluno(tx: Prisma.TransactionClient, vinculoId: string, par: ParDoVinculo): Promise<ContextoAlunoIa> {
  return (await contextoComFichas(tx, vinculoId, par)).contexto;
}

/** De qual prescrição e versão saiu cada ficha do contexto, na mesma ordem de `contexto.fichas`. */
export interface FichaAvaliada {
  prescricaoId: string;
  versao: number;
}

/**
 * O contexto e, à parte, a referência de cada ficha dele. A referência fica na aplicação (a IA
 * aponta a ficha pela posição): é ela que liga uma proposta de alteração à prescrição e à versão
 * avaliadas. As duas saem da MESMA leitura, então as posições sempre coincidem.
 */
export async function contextoComFichas(
  tx: Prisma.TransactionClient, vinculoId: string, par: ParDoVinculo,
): Promise<{ contexto: ContextoAlunoIa; fichas: FichaAvaliada[] }> {
  const lidas = await fichasDoVinculo(tx, vinculoId);
  return {
    contexto: {
      fichas: lidas.map(({ ficha }) => ficha),
      historico: await historicoAutorizado(tx, vinculoId, par.alunoId),
      avaliacoes: await avaliacoesAutorizadas(tx, vinculoId, par.alunoId),
    },
    fichas: lidas.map(({ referencia }) => referencia),
  };
}

async function fichasDoVinculo(tx: Prisma.TransactionClient, vinculoId: string): Promise<{ ficha: FichaDoContextoIa; referencia: FichaAvaliada }[]> {
  const prescricoes = await tx.prescricao.findMany({
    where: { vinculoId, retiradaEm: null },
    orderBy: { id: 'asc' },
    select: { id: true, versoes: { orderBy: { numero: 'desc' }, take: 1, select: {
      numero: true, nome: true, exercicios: { orderBy: { ordem: 'asc' }, select: { exercicioId: true, nome: true, tipo: true, recomendacao: true } },
    } } },
  });
  return prescricoes.flatMap(({ id, versoes }) => versoes.map(({ numero, nome, exercicios }) => ({
    referencia: { prescricaoId: id, versao: numero },
    ficha: {
      nome,
      exercicios: exercicios.map((exercicio) => ({
        exercicioId: exercicio.exercicioId, nome: exercicio.nome, tipo: tipoPrescrito(exercicio.tipo),
        ...(exercicio.recomendacao ? { recomendacao: exercicio.recomendacao as ParametrosPrescricao } : {}),
      })),
    },
  })));
}

async function historicoAutorizado(tx: Prisma.TransactionClient, vinculoId: string, alunoId: string): Promise<SessaoDoContextoIa[]> {
  const vigentes = fontesVigentes(
    await tx.compartilhamentoSessoes.findUnique({ where: { vinculoId } }),
    await tx.retornoSessoes.findUnique({ where: { vinculoId }, select: { id: true, revogadoEm: true } }),
  );
  // As sessões das fichas deste vínculo o personal já acompanha; as demais só com concessão vigente.
  const fontes: Prisma.SessaoPrescritaWhereInput[] = [{ ficha: { prescricao: { vinculoId } } }];
  if (vigentes.periodo || vigentes.retorno) fontes.push(sessoesAutorizadas(vigentes, alunoId));
  const sessoes = await tx.sessaoPrescrita.findMany({
    where: { concluidaEm: { not: null }, OR: fontes },
    orderBy: [{ concluidaEm: 'desc' }, { id: 'desc' }],
    take: MAXIMO_SESSOES_CONTEXTO_IA,
    select: {
      concluidaEm: true,
      ficha: { select: { nome: true, exercicios: { orderBy: { ordem: 'asc' }, select: { exercicioId: true, nome: true } } } },
      registros: { orderBy: [{ exercicioId: 'asc' }, { ordem: 'asc' }], select: {
        exercicioId: true, repeticoes: true, cargaKg: true, duracaoSegundos: true,
      } },
    },
  });
  return sessoes.map(({ concluidaEm, ficha, registros }) => ({
    concluidaEm: concluidaEm!.toISOString(),
    nomeFicha: ficha.nome,
    exercicios: ficha.exercicios,
    registros: registros.map((registro) => ({
      exercicioId: registro.exercicioId,
      ...(registro.repeticoes === null ? {} : { repeticoes: registro.repeticoes }),
      ...(registro.cargaKg === null ? {} : { cargaKg: registro.cargaKg }),
      ...(registro.duracaoSegundos === null ? {} : { duracaoSegundos: registro.duracaoSegundos }),
    })),
  }));
}

/** Campos de texto e medidas, listados um a um: a relação de fotos fica de fora da consulta. */
const camposAvaliacao = {
  data: true, objetivos: true, experiencia: true, limitacoes: true, observacoes: true,
  pesoKg: true, alturaCm: true, circunferencias: true, testes: true,
} satisfies Prisma.AvaliacaoSelect;

async function avaliacoesAutorizadas(tx: Prisma.TransactionClient, vinculoId: string, alunoId: string): Promise<AvaliacaoDoContextoIa[]> {
  // Rascunho é privado do personal e o aluno ainda não o viu: só o que foi publicado entra.
  const proprias = await tx.avaliacao.findMany({
    where: { vinculoId, publicadaEm: { not: null } },
    orderBy: [{ data: 'desc' }, { id: 'asc' }], take: MAXIMO_AVALIACOES_CONTEXTO_IA, select: camposAvaliacao,
  });
  const concessoes = await tx.compartilhamentoAvaliacao.findMany({
    where: { vinculoId, alunoId, revogadoEm: null },
    orderBy: [{ concedidoEm: 'desc' }, { id: 'asc' }], take: MAXIMO_AVALIACOES_CONTEXTO_IA,
    select: { avaliacaoId: true, revisao: true },
  });
  const compartilhadas: AvaliacaoDoContextoIa[] = [];
  for (const { avaliacaoId, revisao } of concessoes) {
    // A revisão concedida, não a atual: a mesma projeção que o personal lê no app.
    const avaliacao = await projetarRevisaoPublicada(tx, avaliacaoId, revisao);
    if (avaliacao) {
      compartilhadas.push(semIndefinidos({
        data: avaliacao.data, objetivos: avaliacao.objetivos, experiencia: avaliacao.experiencia, limitacoes: avaliacao.limitacoes,
        observacoes: avaliacao.observacoes, pesoKg: avaliacao.pesoKg, alturaCm: avaliacao.alturaCm,
        circunferencias: avaliacao.circunferencias ?? [], testes: avaliacao.testes ?? [],
      }));
    }
  }
  const lidas = proprias.map((avaliacao) => semIndefinidos({
    data: avaliacao.data.toISOString().slice(0, 10),
    objetivos: semNulo(avaliacao.objetivos), experiencia: semNulo(avaliacao.experiencia),
    limitacoes: semNulo(avaliacao.limitacoes), observacoes: semNulo(avaliacao.observacoes),
    pesoKg: semNulo(avaliacao.pesoKg), alturaCm: semNulo(avaliacao.alturaCm),
    circunferencias: avaliacao.circunferencias as unknown as CircunferenciaAvaliacao[],
    testes: avaliacao.testes as unknown as TesteAvaliacao[],
  }));
  return [...lidas, ...compartilhadas].sort((a, b) => b.data.localeCompare(a.data)).slice(0, MAXIMO_AVALIACOES_CONTEXTO_IA);
}

function semIndefinidos(avaliacao: AvaliacaoDoContextoIa): AvaliacaoDoContextoIa {
  return Object.fromEntries(Object.entries(avaliacao).filter(([, valor]) => valor !== undefined)) as unknown as AvaliacaoDoContextoIa;
}

/** Exercícios que o personal pode prescrever: o catálogo global e o próprio dele. */
export async function catalogoParaIa(tx: Prisma.TransactionClient, personalId: string): Promise<ExercicioDoCatalogoIa[]> {
  const exercicios = await tx.exercise.findMany({
    where: filtroCatalogoPrescricao(personalId),
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, trackingType: true, groupMuscle: true, equipment: true, isCustom: true },
  });
  return exercicios.map((item) => ({
    id: item.id, nome: item.name, tipo: tipoPrescrito(item.trackingType), grupoMuscular: item.groupMuscle,
    ...(item.equipment ? { equipamento: item.equipment } : {}), ...(item.isCustom ? { proprio: true } : {}),
  }));
}
