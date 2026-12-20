import type { Prisma } from '@prisma/client';

import { catalogoParaIa, contextoDoAluno, MAXIMO_AVALIACOES_CONTEXTO_IA, MAXIMO_SESSOES_CONTEXTO_IA } from './contexto-aluno-ia';

const vinculoId = 'vinculo-1';
const par = { personalId: 'personal-1', alunoId: 'aluno-1' };
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

const avaliacaoPropria = {
  data: dia('2026-12-10'), objetivos: 'Hipertrofia', experiencia: null, limitacoes: 'Ombro direito', observacoes: null,
  pesoKg: 80.5, alturaCm: null, circunferencias: [{ nome: 'Braço', valorCm: 36 }], testes: [],
};
const avaliacaoCompartilhada = {
  id: 'avaliacao-de-outro-vinculo', publicadaEm: new Date('2026-11-02T10:00:00.000Z'), revisaoAtual: 2, data: dia('2026-11-01'),
  objetivos: 'Emagrecimento', experiencia: 'Iniciante', limitacoes: null, observacoes: null, pesoKg: null, alturaCm: 172,
  circunferencias: [], testes: [{ nome: 'Cooper', resultado: '2100', unidade: 'm' }],
};
const sessao = {
  concluidaEm: new Date('2026-12-15T12:00:00.000Z'),
  ficha: { nome: 'Treino A', exercicios: [{ exercicioId: 'supino', nome: 'Supino reto' }] },
  registros: [
    { exercicioId: 'supino', repeticoes: 10, cargaKg: 40, duracaoSegundos: null },
    { exercicioId: 'prancha', repeticoes: null, cargaKg: null, duracaoSegundos: 45 },
  ],
};

function banco(extra: Record<string, unknown> = {}) {
  const tx = {
    prescricao: { findMany: jest.fn(async () => [
      { versoes: [{ nome: 'Treino A', exercicios: [
        { exercicioId: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10 } },
        { exercicioId: 'prancha', nome: 'Prancha', tipo: 'hold', recomendacao: null },
      ] }] },
      { versoes: [] },
    ]) },
    compartilhamentoSessoes: { findUnique: jest.fn(async () => null as unknown) },
    retornoSessoes: { findUnique: jest.fn(async () => null as unknown) },
    sessaoPrescrita: { findMany: jest.fn(async () => [sessao]) },
    avaliacao: { findMany: jest.fn(async () => [avaliacaoPropria]), findFirst: jest.fn(async () => avaliacaoCompartilhada as unknown) },
    compartilhamentoAvaliacao: { findMany: jest.fn(async () => [] as unknown[]) },
    revisaoAvaliacao: { findUnique: jest.fn(async () => null as unknown) },
    exercise: { findMany: jest.fn(async () => [
      { id: 'supino', name: 'Supino reto', trackingType: 'reps_load', groupMuscle: 'peito', equipment: 'barra', isCustom: false },
      { id: 'meu', name: 'Meu exercício', trackingType: null, groupMuscle: 'costas', equipment: null, isCustom: true },
    ]) },
    ...extra,
  };
  return tx;
}
const comoTx = (tx: ReturnType<typeof banco>) => tx as unknown as Prisma.TransactionClient;

describe('contextoDoAluno', () => {
  it('monta as fichas vigentes do vínculo, o histórico e as avaliações publicadas, sem identidade do aluno', async () => {
    const tx = banco();

    const contexto = await contextoDoAluno(comoTx(tx), vinculoId, par);

    expect(contexto).toEqual({
      fichas: [{ nome: 'Treino A', exercicios: [
        { exercicioId: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10 } },
        { exercicioId: 'prancha', nome: 'Prancha', tipo: 'hold' },
      ] }],
      historico: [{
        concluidaEm: '2026-12-15T12:00:00.000Z', nomeFicha: 'Treino A', exercicios: [{ exercicioId: 'supino', nome: 'Supino reto' }],
        registros: [{ exercicioId: 'supino', repeticoes: 10, cargaKg: 40 }, { exercicioId: 'prancha', duracaoSegundos: 45 }],
      }],
      avaliacoes: [{
        data: '2026-12-10', objetivos: 'Hipertrofia', limitacoes: 'Ombro direito', pesoKg: 80.5,
        circunferencias: [{ nome: 'Braço', valorCm: 36 }], testes: [],
      }],
    });
    const texto = JSON.stringify(contexto);
    expect(texto).not.toContain(par.alunoId);
    expect(texto).not.toContain(vinculoId);
  });

  it('lê só as fichas não retiradas deste vínculo', async () => {
    const tx = banco();
    await contextoDoAluno(comoTx(tx), vinculoId, par);
    expect(tx.prescricao.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { vinculoId, retiradaEm: null } }));
  });

  it('sem concessão do aluno, o histórico é só o das fichas do próprio vínculo', async () => {
    const tx = banco();
    await contextoDoAluno(comoTx(tx), vinculoId, par);
    expect(tx.sessaoPrescrita.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { concluidaEm: { not: null }, OR: [{ ficha: { prescricao: { vinculoId } } }] },
      take: MAXIMO_SESSOES_CONTEXTO_IA, orderBy: [{ concluidaEm: 'desc' }, { id: 'desc' }],
    }));
  });

  it('com período e retorno vigentes, soma só as sessões dessas concessões', async () => {
    const periodo = { id: 'periodo-1', vinculoId, inicioUtc: new Date('2026-10-01T03:00:00.000Z'), fimUtc: new Date('2026-11-01T03:00:00.000Z'), revogadoEm: null };
    const tx = banco({
      compartilhamentoSessoes: { findUnique: jest.fn(async () => periodo) },
      retornoSessoes: { findUnique: jest.fn(async () => ({ id: 'retorno-1', revogadoEm: null })) },
    });
    await contextoDoAluno(comoTx(tx), vinculoId, par);
    expect(tx.sessaoPrescrita.findMany.mock.calls[0]).toEqual([expect.objectContaining({ where: { concluidaEm: { not: null }, OR: [
      { ficha: { prescricao: { vinculoId } } },
      { concluidaEm: { not: null }, OR: [
        { concluidaEm: { gte: periodo.inicioUtc, lt: periodo.fimUtc }, ficha: { prescricao: { vinculo: { alunoId: par.alunoId } } } },
        { retornos: { some: { retornoId: 'retorno-1' } } },
      ] },
    ] } })]);
  });

  it('concessões revogadas não ampliam o histórico', async () => {
    const tx = banco({
      compartilhamentoSessoes: { findUnique: jest.fn(async () => ({ id: 'periodo-1', revogadoEm: new Date() })) },
      retornoSessoes: { findUnique: jest.fn(async () => ({ id: 'retorno-1', revogadoEm: new Date() })) },
    });
    await contextoDoAluno(comoTx(tx), vinculoId, par);
    expect(tx.sessaoPrescrita.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { concluidaEm: { not: null }, OR: [{ ficha: { prescricao: { vinculoId } } }] },
    }));
  });

  it('das avaliações lê só as publicadas do vínculo e nunca seleciona as fotos', async () => {
    const tx = banco();
    await contextoDoAluno(comoTx(tx), vinculoId, par);
    const [{ where, select, take }] = tx.avaliacao.findMany.mock.calls[0] as unknown as [{ where: unknown; select: Record<string, unknown>; take: number }];
    expect(where).toEqual({ vinculoId, publicadaEm: { not: null } });
    expect(take).toBe(MAXIMO_AVALIACOES_CONTEXTO_IA);
    expect(Object.keys(select).sort()).toEqual(
      ['alturaCm', 'circunferencias', 'data', 'experiencia', 'limitacoes', 'objetivos', 'observacoes', 'pesoKg', 'testes'],
    );
  });

  it('inclui a avaliação que o aluno compartilhou com este vínculo, na revisão concedida, sem o identificador dela', async () => {
    const tx = banco({ compartilhamentoAvaliacao: { findMany: jest.fn(async () => [{ avaliacaoId: avaliacaoCompartilhada.id, revisao: 2 }]) } });

    const { avaliacoes } = await contextoDoAluno(comoTx(tx), vinculoId, par);

    expect(tx.compartilhamentoAvaliacao.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { vinculoId, alunoId: par.alunoId, revogadoEm: null },
    }));
    expect(avaliacoes.map(({ data }) => data)).toEqual(['2026-12-10', '2026-11-01']);
    expect(avaliacoes[1]).toEqual({
      data: '2026-11-01', objetivos: 'Emagrecimento', experiencia: 'Iniciante', alturaCm: 172,
      circunferencias: [], testes: [{ nome: 'Cooper', resultado: '2100', unidade: 'm' }],
    });
    expect(JSON.stringify(avaliacoes)).not.toContain(avaliacaoCompartilhada.id);
  });

  it('ignora a concessão cuja avaliação deixou de estar publicada', async () => {
    const tx = banco({ compartilhamentoAvaliacao: { findMany: jest.fn(async () => [{ avaliacaoId: 'sumiu', revisao: 1 }]) } });
    tx.avaliacao.findFirst.mockResolvedValue(null);
    expect((await contextoDoAluno(comoTx(tx), vinculoId, par)).avaliacoes).toHaveLength(1);
  });

  it('limita as avaliações às mais recentes', async () => {
    const tx = banco();
    tx.avaliacao.findMany.mockResolvedValue(Array.from({ length: 5 }, (_, i) => ({ ...avaliacaoPropria, data: dia(`2026-12-0${i + 1}`) })));
    tx.compartilhamentoAvaliacao.findMany.mockResolvedValue([{ avaliacaoId: avaliacaoCompartilhada.id, revisao: 2 }]);
    const { avaliacoes } = await contextoDoAluno(comoTx(tx), vinculoId, par);
    expect(avaliacoes.map(({ data }) => data)).toEqual(['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01']);
  });
});

describe('catalogoParaIa', () => {
  it('lista o catálogo global e o próprio do personal, marcando o próprio', async () => {
    const tx = banco();

    expect(await catalogoParaIa(comoTx(tx), par.personalId)).toEqual([
      { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', grupoMuscular: 'peito', equipamento: 'barra' },
      { id: 'meu', nome: 'Meu exercício', tipo: 'reps_load', grupoMuscular: 'costas', proprio: true },
    ]);
    expect(tx.exercise.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { deletedAt: null, OR: [{ isCustom: false, userId: null }, { isCustom: true, userId: par.personalId }] },
    }));
  });
});
