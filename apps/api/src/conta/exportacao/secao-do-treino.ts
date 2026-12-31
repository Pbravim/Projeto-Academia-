import { semTecnicos, type Tx } from './comum';

/**
 * O que o app sincroniza. Registros apagados no app ainda têm uma linha aqui (com `deletedAt`), porque os outros aparelhos
 * precisam saber da exclusão: enquanto estiverem no servidor, também são dados da pessoa e saem na exportação.
 */
export async function treino(tx: Tx, contaId: string) {
  const where = { userId: contaId };
  const treinos = await tx.treino.findMany({ where, orderBy: { createdAt: 'asc' }, include: { treinoExercicios: { orderBy: { ordem: 'asc' } } } });
  const sessoes = await tx.sessaoTreino.findMany({
    where,
    orderBy: { dataHoraInicio: 'asc' },
    include: {
      sessaoExercicios: {
        orderBy: { ordem: 'asc' },
        include: { seriesRegistradas: { orderBy: { ordem: 'asc' }, include: { segmentos: { orderBy: { ordem: 'asc' } } } } },
      },
    },
  });
  const planos = await tx.plano.findMany({ where, orderBy: { createdAt: 'asc' }, include: { blocos: { orderBy: { ordem: 'asc' } } } });
  const alternativas = await tx.exerciseAlternative.findMany({ where, orderBy: [{ exercicioId: 'asc' }, { alternativaId: 'asc' }] });
  const nomes = await nomesDosExercicios(tx, contaId, [
    ...treinos.flatMap(({ treinoExercicios }) => treinoExercicios.map(({ exercicioId }) => exercicioId)),
    ...alternativas.flatMap(({ exercicioId, alternativaId }) => [exercicioId, alternativaId]),
  ]);
  const ajustes = await tx.userSetting.findMany({ where, orderBy: { key: 'asc' }, select: { key: true, value: true, updatedAt: true, deletedAt: true } });

  return semTecnicos({
    treinos: treinos.map(({ treinoExercicios, ...dados }) => ({
      ...dados, exercicios: treinoExercicios.map((item) => ({ ...item, nome: nomes.get(item.exercicioId) ?? null })),
    })),
    sessoes: sessoes.map(({ sessaoExercicios, ...sessao }) => ({
      ...sessao, exercicios: sessaoExercicios.map(({ seriesRegistradas, ...item }) => ({ ...item, series: seriesRegistradas })),
    })),
    peso: await tx.registroPeso.findMany({ where, orderBy: { dataRegistro: 'asc' } }),
    medidas: await tx.medidaCorporal.findMany({ where, orderBy: { dataRegistro: 'asc' } }),
    planos,
    exerciciosProprios: await tx.exercise.findMany({ where, orderBy: { createdAt: 'asc' } }),
    alternativas: alternativas.map((item) => ({
      ...item, exercicio: nomes.get(item.exercicioId) ?? null, alternativa: nomes.get(item.alternativaId) ?? null,
    })),
    ajustes: ajustes.map(({ key, value, ...datas }) => ({ chave: key, valor: value, ...datas })),
    treinosCompartilhadosPorCodigo: await tx.codigoTreino.findMany({
      where: { donoId: contaId }, orderBy: { criadoEm: 'asc' }, select: { criadoEm: true, expiraEm: true, conteudo: true },
    }),
  });
}

/** Do catálogo ou da própria conta; o id de um exercício de outra pessoa não revela o nome dele. */
async function nomesDosExercicios(tx: Tx, contaId: string, ids: string[]): Promise<Map<string, string>> {
  const exercicios = await tx.exercise.findMany({
    where: { id: { in: [...new Set(ids)] }, OR: [{ userId: null }, { userId: contaId }] }, select: { id: true, name: true },
  });
  return new Map(exercicios.map(({ id, name }) => [id, name]));
}
