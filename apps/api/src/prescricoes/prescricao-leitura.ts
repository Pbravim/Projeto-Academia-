import type { ParametrosPrescricao, PrescricaoRecebida, RegistroExercicioPrescrito, SessaoPrescritaRecebida } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

import { tipoPrescrito } from './prescricao-catalogo';
import { type DadosDaVersao, dadosRecebidos } from './prescricao-dados';

const identidade = { id: true, name: true, email: true } as const;
export const alunoDaPrescricao = { select: identidade } as const;

export const comFicha = {
  exercicios: { orderBy: { ordem: 'asc' } },
  prescricao: { include: { vinculo: { include: { aluno: alunoDaPrescricao } } } },
} satisfies Prisma.VersaoPrescricaoInclude;

export const comSessao = {
  ficha: { include: comFicha },
  registros: { orderBy: [{ exercicioId: 'asc' }, { ordem: 'asc' }] },
} satisfies Prisma.SessaoPrescritaInclude;

/** A versão como está no banco, com tudo o que a próxima versão precisa manter. */
export type FichaGravada = Prisma.VersaoPrescricaoGetPayload<{ include: typeof comFicha }>;
/** O bastante para exibir. */
export type Ficha = Omit<FichaGravada, keyof DadosDaVersao> & DadosDaVersao;
export type Sessao = Omit<Prisma.SessaoPrescritaGetPayload<{ include: typeof comSessao }>, 'ficha'> & { ficha: Ficha };

export function identidadeAluno(aluno: { id: string; name: string | null; email: string }) {
  return { id: aluno.id, nome: aluno.name?.trim() || aluno.email };
}

export function fichaRecebida(ficha: Ficha, incluirEstado = true): PrescricaoRecebida {
  const { vinculo, arquivada, estadoRev, retiradaEm } = ficha.prescricao;
  return {
    id: ficha.prescricaoId,
    vinculoId: vinculo.id,
    autor: { id: vinculo.personalId, nome: ficha.prescricao.nomeAutor },
    aluno: identidadeAluno(vinculo.aluno),
    nome: ficha.nome,
    versao: ficha.numero,
    publicadaEm: ficha.publicadaEm.toISOString(),
    ...dadosRecebidos(ficha),
    ...(incluirEstado && estadoRev ? { arquivada, estadoRev } : {}),
    ...(incluirEstado && retiradaEm ? { retiradaEm: retiradaEm.toISOString() } : {}),
    exercicios: ficha.exercicios.map((exercicio) => ({
      id: exercicio.exercicioId, nome: exercicio.nome, tipo: tipoPrescrito(exercicio.tipo),
      ...(exercicio.recomendacao ? { recomendacao: exercicio.recomendacao as ParametrosPrescricao } : {}),
      ...(exercicio.proprio ? { proprio: true } : {}),
      ...(exercicio.instrucoes ? { instrucoes: exercicio.instrucoes } : {}),
      ...(exercicio.midiaId || exercicio.midiaUrl ? { temMidia: true } : {}),
    })),
  };
}

export function registroRecebido(registro: Sessao['registros'][number]): RegistroExercicioPrescrito {
  return {
    exercicioId: registro.exercicioId,
    ...(registro.repeticoes === null ? {} : { repeticoes: registro.repeticoes }),
    ...(registro.cargaKg === null ? {} : { cargaKg: registro.cargaKg }),
    ...(registro.duracaoSegundos === null ? {} : { duracaoSegundos: registro.duracaoSegundos }),
  };
}

export function sessaoRecebida(sessao: Sessao): SessaoPrescritaRecebida {
  return {
    id: sessao.id,
    ficha: fichaRecebida(sessao.ficha, false),
    iniciadaEm: sessao.iniciadaEm.toISOString(),
    concluidaEm: sessao.concluidaEm?.toISOString() ?? null,
    registros: sessao.registros.map(registroRecebido),
  };
}
