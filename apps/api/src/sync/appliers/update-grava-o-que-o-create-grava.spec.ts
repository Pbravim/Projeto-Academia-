import { applyExerciseAlternatives } from './exercise-alternatives.applier';
import { applyExercises } from './exercises.applier';
import { applyMedidasCorporais } from './medidas-corporais.applier';
import { applyPlanoBlocos, applyPlanos } from './planos.applier';
import { applyRegistrosPeso } from './registros-peso.applier';
import { applySerieSegmentos } from './serie-segmentos.applier';
import { applySeriesRegistradas } from './series-registradas.applier';
import { applySessaoExercicios } from './sessao-exercicios.applier';
import { applySessaoTreinos } from './sessao-treinos.applier';
import { applyTreinoExercicios } from './treino-exercicios.applier';
import { applyTreinos } from './treinos.applier';
import { applyUserSettings } from './user-settings.applier';

const T = '2026-12-30T10:00:00.000Z';

/** Um pai que pertence à conta, para qualquer pergunta de posse; nenhuma linha guardada. */
function gravar(applier: (ctx: any, rows: any) => Promise<void>, tabela: string, linha: object = {}) {
  const upsert = jest.fn();
  const tx = new Proxy({}, {
    get: (_, nome) => nome === '$queryRaw' ? undefined
      : { upsert, findMany: async () => (nome === tabela ? [] : [{ id: 'pai', userId: 'u1' }]) },
  });
  const row = {
    id: 'x', treinoId: 'pai', sessaoTreinoId: 'pai', sessaoExercicioId: 'pai', serieId: 'pai', planoId: 'pai', isCustom: true,
    createdAt: T, updatedAt: T, deletedAt: null, ...linha,
  };
  return applier({ tx, userId: 'u1', now: new Date(T), log: { warn: jest.fn() } }, [row])
    .then(() => upsert.mock.calls[0][0] as { create: Record<string, unknown>; update: Record<string, unknown> });
}

describe('o update do sync grava tudo o que o create grava, menos o que nunca muda', () => {
  // Cada campo fora do `update` precisa estar aqui, com o motivo de o app nunca mudá-lo numa linha existente.
  const IDENTIDADE = ['id', 'userId', 'createdAt'];
  it.each<[string, (ctx: any, rows: any) => Promise<void>, string[]]>([
    ['exercise', applyExercises, ['isCustom']], // nunca se confia no valor do aparelho
    ['treino', applyTreinos, []],
    ['treinoExercicio', applyTreinoExercicios, ['treinoId', 'exercicioId']], // trocar o exercício da ficha cria outro item
    ['sessaoTreino', applySessaoTreinos, ['dataHoraInicio']], // definida ao iniciar
    ['sessaoExercicio', applySessaoExercicios, ['sessaoTreinoId']],
    ['serieRegistrada', applySeriesRegistradas, ['sessaoExercicioId']],
    ['serieSegmento', applySerieSegmentos, ['serieId']],
    ['registroPeso', applyRegistrosPeso, []],
    ['userSetting', applyUserSettings, ['key']],
    ['exerciseAlternative', applyExerciseAlternatives, ['exercicioId', 'alternativaId']], // são a chave
    ['plano', applyPlanos, []],
    ['planoBloco', applyPlanoBlocos, []],
    ['medidaCorporal', applyMedidasCorporais, []],
  ])('%s', async (tabela, applier, fixos) => {
    const { create, update } = await gravar(applier, tabela);
    expect(Object.keys(create).filter((campo) => !(campo in update) && !IDENTIDADE.includes(campo)).sort()).toEqual([...fixos].sort());
  });
});

it('sessão que entrou sem a ficha ganha a ligação quando a ficha chega, e nunca a perde', async () => {
  expect((await gravar(applySessaoTreinos, 'sessaoTreino')).update).toMatchObject({ treinoId: 'pai' });
  expect((await gravar(applySessaoTreinos, 'sessaoTreino', { treinoId: 'desconhecida' })).update).not.toHaveProperty('treinoId');
  expect((await gravar(applySessaoTreinos, 'sessaoTreino', { treinoId: null })).update).not.toHaveProperty('treinoId');
});
