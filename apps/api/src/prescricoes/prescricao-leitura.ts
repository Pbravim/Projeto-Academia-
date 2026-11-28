import type { PrescricaoRecebida, RegistroExercicioPrescrito, SessaoPrescritaRecebida } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

import { tipoPrescrito } from './prescricao-catalogo';

const identidade = { id: true, name: true, email: true } as const;
export const alunoDaPrescricao = { select: identidade } as const;
const autorDaPrescricao = {
  select: { ...identidade, cadastroProfissional: { select: { nome: true } } },
} as const;

export const comFicha = {
  exercicios: { orderBy: { ordem: 'asc' } },
  prescricao: { include: { vinculo: { include: { personal: autorDaPrescricao, aluno: alunoDaPrescricao } } } },
} satisfies Prisma.VersaoPrescricaoInclude;

export const comSessao = {
  ficha: { include: comFicha },
  registros: { orderBy: [{ exercicioId: 'asc' }, { ordem: 'asc' }] },
} satisfies Prisma.SessaoPrescritaInclude;

export type Ficha = Prisma.VersaoPrescricaoGetPayload<{ include: typeof comFicha }>;
export type Sessao = Prisma.SessaoPrescritaGetPayload<{ include: typeof comSessao }>;

export function identidadeAluno(aluno: { id: string; name: string | null; email: string }) {
  return { id: aluno.id, nome: aluno.name?.trim() || aluno.email };
}

export function fichaRecebida(ficha: Ficha): PrescricaoRecebida {
  const { vinculo } = ficha.prescricao;
  const autor = identidadeAluno(vinculo.personal);
  return {
    id: ficha.prescricaoId,
    vinculoId: vinculo.id,
    autor: { ...autor, nome: vinculo.personal.cadastroProfissional?.nome ?? autor.nome },
    aluno: identidadeAluno(vinculo.aluno),
    nome: ficha.nome,
    versao: ficha.numero,
    publicadaEm: ficha.publicadaEm.toISOString(),
    exercicios: ficha.exercicios.map((exercicio) => ({
      id: exercicio.exercicioId, nome: exercicio.nome, tipo: tipoPrescrito(exercicio.tipo),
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
    ficha: fichaRecebida(sessao.ficha),
    iniciadaEm: sessao.iniciadaEm.toISOString(),
    concluidaEm: sessao.concluidaEm?.toISOString() ?? null,
    registros: sessao.registros.map(registroRecebido),
  };
}
