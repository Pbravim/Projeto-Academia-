import { Prisma } from '@prisma/client';

import { applyExerciseAlternatives, mapExerciseAlternative } from './exercise-alternatives.applier';
import { applyExercises, mapExercise } from './exercises.applier';
import { applyMedidasCorporais, mapMedidaCorporal } from './medidas-corporais.applier';
import { applyPlanoBlocos, applyPlanos, mapPlano, mapPlanoBloco } from './planos.applier';
import { applyRegistrosPeso, mapRegistroPeso } from './registros-peso.applier';
import { applySerieSegmentos, mapSerieSegmento } from './serie-segmentos.applier';
import { applySeriesRegistradas, mapSerieRegistrada } from './series-registradas.applier';
import { applySessaoExercicios, mapSessaoExercicio } from './sessao-exercicios.applier';
import { applySessaoTreinos, mapSessaoTreino } from './sessao-treinos.applier';
import { applyTreinoExercicios, mapTreinoExercicio } from './treino-exercicios.applier';
import { applyTreinos, mapTreino } from './treinos.applier';
import type { ApplyCtx } from './types';
import { applyUserSettings, mapUserSetting } from './user-settings.applier';

// Issue #221: aparelho A edita sem internet; aparelho B edita depois e sincroniza primeiro. Quando A
// sincroniza, a linha guardada vence. Os appliers marcados com `soCarimba` não regravam conteúdo: a
// cópia lida pode já estar velha se um terceiro aparelho gravou no meio. Os demais mandam a linha
// guardada para o upsert, e o Prisma valida o `create` mesmo ao atualizar: ela precisa estar inteira.

type Linha = Record<string, any>;

const CRIADA = '2026-12-30T09:00:00.000Z';
const EDICAO_DE_A = '2026-12-30T10:00:00.000Z';
const EDICAO_DE_B = '2026-12-30T11:00:00.000Z';
const AGORA = new Date('2026-12-30T12:00:00.000Z');
const EDICAO_NOVA = '2026-12-30T11:30:00.000Z';
const CHAVES = ['id', 'key', 'exercicioId', 'alternativaId'];

/** Tabela em memória que, como o Prisma, só devolve as colunas pedidas no `select`. */
function tabela(linhas: Linha[] = []) {
  const combina = (linha: Linha, where: Linha): boolean => CHAVES.every((chave) => {
    const filtro = where[chave];
    return filtro === undefined || (filtro.in ? filtro.in.includes(linha[chave]) : filtro === linha[chave]);
  }) && (where.userId === undefined || where.userId === linha.userId)
    && (where.OR === undefined || where.OR.some((ou: Linha) => combina(linha, ou)));
  return {
    findMany: jest.fn(async ({ where, select }: any) => linhas.filter((l) => combina(l, where)).map((l) => (
      select ? Object.fromEntries(Object.keys(select).map((coluna) => [coluna, l[coluna]])) : { ...l }
    ))),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const atual = linhas.find((l) => combina(l, where.userId_id ?? where));
      if (atual) Object.assign(atual, update);
      else linhas.push({ ...create });
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const alvos = linhas.filter((l) => combina(l, where));
      alvos.forEach((l) => Object.assign(l, data));
      return { count: alvos.length };
    }),
  };
}

/** Colunas que o Prisma exige no `create`: obrigatórias, sem valor padrão (lidas do schema gerado). */
function obrigatorias(modelo: string): string[] {
  const campos = Prisma.dmmf.datamodel.models.find((m) => m.name === modelo)!.fields;
  return campos.filter((f) => f.kind !== 'object' && f.isRequired && !f.hasDefaultValue).map((f) => f.name);
}

interface Caso {
  modelo: string;
  aplicar: (ctx: ApplyCtx, linhas: any[]) => Promise<void>;
  mapear: (linha: any) => Linha;
  linha: Linha;
  pais?: Record<string, Linha[]>;
  /** Guardada vence: só `serverUpdatedAt` é gravado, sem upsert. */
  soCarimba?: true;
}

const dono = { userId: 'u1' };
const alvos = { duracaoRecomendadaSegundos: 60, distanciaRecomendadaMetros: 500, intensidadeRecomendada: 7 };
const prescricao = {
  seriesRecomendadas: 4, execucoesRecomendadas: 8, execucoesMaximas: 12, rirAlvo: 2, cargaPadrao: 50,
  tempoDescansoSegundos: 90, metodo: 'bi_set', grupoId: 'g1', ...alvos,
};

const casos: Caso[] = [
  { modelo: 'RegistroPeso', soCarimba: true, aplicar: applyRegistrosPeso, mapear: mapRegistroPeso,
    linha: { id: 'x1', pesoKg: 80.5, dataRegistro: CRIADA, observacao: 'de B' } },
  { modelo: 'SessaoTreino', soCarimba: true, aplicar: applySessaoTreinos, mapear: mapSessaoTreino,
    pais: { treino: [{ id: 't1', ...dono }] },
    linha: { id: 'x1', treinoId: 't1', treinoNomeSnapshot: 'Treino de B', dataHoraInicio: CRIADA, dataHoraFim: EDICAO_DE_B,
      status: 'finalizada', arquivado: true } },
  { modelo: 'SessaoExercicio', soCarimba: true, aplicar: applySessaoExercicios, mapear: mapSessaoExercicio,
    pais: { sessaoTreino: [{ id: 's1', ...dono }] },
    linha: { id: 'x1', sessaoTreinoId: 's1', exercicioId: 'e1', ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito',
      categoriaSnapshot: 'Composto', equipamentoSnapshot: 'Barra', musculoAlvoSnapshot: '["Peitoral"]', nomeOriginalSnapshot: 'Crucifixo',
      movementPatternSnapshot: 'Horizontal Push', realizado: true, substituidoPorExercicioId: 'e2', substituicaoMotivo: 'equipamento',
      trackingTypeSnapshot: 'reps_load', ...prescricao } },
  { modelo: 'SerieRegistrada', soCarimba: true, aplicar: applySeriesRegistradas, mapear: mapSerieRegistrada,
    pais: { sessaoExercicio: [{ id: 'se1' }] },
    linha: { id: 'x1', sessaoExercicioId: 'se1', tipoSerie: 'normal', ordem: 2, cargaKg: 60, repeticoes: 8, duracaoSegundos: 30,
      distanciaMetros: 100, intensidade: 6, observacao: 'de B' } },
  { modelo: 'SerieSegmento', soCarimba: true, aplicar: applySerieSegmentos, mapear: mapSerieSegmento,
    pais: { serieRegistrada: [{ id: 'sr1' }] },
    linha: { id: 'x1', serieId: 'sr1', ordem: 2, cargaKg: 40, repeticoes: 6, descansoSegundos: 15 } },
  { modelo: 'TreinoExercicio', soCarimba: true, aplicar: applyTreinoExercicios, mapear: mapTreinoExercicio,
    pais: { treino: [{ id: 't1', ...dono }] },
    linha: { id: 'x1', treinoId: 't1', exercicioId: 'e1', ordem: 3, ...prescricao } },
  { modelo: 'Exercise', soCarimba: true, aplicar: applyExercises, mapear: mapExercise,
    linha: { id: 'x1', name: 'Rosca de B', normalizedName: 'rosca de b', groupMuscle: 'Bíceps', category: 'Isolado', equipment: 'Halter',
      loadUnit: 'kg', isCustom: true, mediaOnline: 'https://exemplo.test/m', mediaLocal: 'm.gif', musculoAlvo: '["Bíceps"]',
      movementPattern: 'Elbow Flexion', stabilizers: '["Antebraço"]', executionType: 'Bilateral', nameVariations: '["Curl"]',
      primaryEquipment: 'Dumbbell', secondaryEquipment: 'Bench', catalogVersion: 5, trackingType: 'reps_load' } },
  { modelo: 'Treino', aplicar: applyTreinos, mapear: mapTreino,
    linha: { id: 'x1', name: 'Treino de B', objetivo: 'força' } },
  { modelo: 'UserSetting', aplicar: applyUserSettings, mapear: mapUserSetting, linha: { key: 'tema', value: 'escuro' } },
  { modelo: 'ExerciseAlternative', aplicar: applyExerciseAlternatives, mapear: mapExerciseAlternative,
    linha: { exercicioId: 'e1', alternativaId: 'e2' } },
  { modelo: 'Plano', aplicar: applyPlanos, mapear: mapPlano,
    linha: { id: 'x1', nome: 'Plano de B', dataInicio: '2026-12-28', ativo: true } },
  { modelo: 'PlanoBloco', aplicar: applyPlanoBlocos, mapear: mapPlanoBloco,
    pais: { plano: [{ id: 'p1', ...dono }] },
    linha: { id: 'x1', planoId: 'p1', ordem: 1, nome: 'Bloco de B', objetivo: 'forca', semanas: 4, regra: 'livre', regraParams: '{}',
      semana: { seg: 't1', ter: null, qua: null, qui: null, sex: null, sab: null, dom: null } } },
  { modelo: 'MedidaCorporal', aplicar: applyMedidasCorporais, mapear: mapMedidaCorporal,
    linha: { id: 'x1', dataRegistro: CRIADA, valores: { 'circ.cintura': 80 }, observacao: 'de B' } },
];

const nomeDaTabela = (modelo: string) => modelo[0].toLowerCase() + modelo.slice(1);

function preparar({ modelo, pais = {} }: Caso, guardadas: Linha[]) {
  const alvo = tabela(guardadas);
  const tx = {
    ...Object.fromEntries(Object.entries(pais).map(([nome, linhas]) => [nome, tabela(linhas)])),
    [nomeDaTabela(modelo)]: alvo,
  };
  return { alvo, ctx: { tx, userId: 'u1', now: AGORA, log: { warn: jest.fn() } } as unknown as ApplyCtx };
}

const RELOGIO_DE_A = { createdAt: CRIADA, updatedAt: EDICAO_DE_A, deletedAt: null };

async function sincronizarA(caso: Caso, relogioDeB: Linha) {
  const guardada = { ...caso.linha, createdAt: CRIADA, ...relogioDeB, ...dono };
  const { alvo, ctx } = preparar(caso, [{ ...guardada }]);
  await caso.aplicar(ctx, [{ ...caso.linha, ...RELOGIO_DE_A }]);
  return { guardada, alvo };
}

async function upsertDeA(caso: Caso, relogioDeB: Linha) {
  const { guardada, alvo } = await sincronizarA(caso, relogioDeB);
  expect(alvo.upsert).toHaveBeenCalledTimes(1);
  return { guardada, ...alvo.upsert.mock.calls[0][0] } as { guardada: Linha; create: Linha; update: Linha };
}

describe('conflito entre aparelhos: a linha guardada vence', () => {
  it('cobre todas as tabelas que o sync grava', () => {
    // Tabela sincronizada nova = modelo com `serverUpdatedAt`; precisa de um caso aqui.
    const sincronizados = Prisma.dmmf.datamodel.models
      .filter((m) => m.fields.some((f) => f.name === 'serverUpdatedAt')).map((m) => m.name);
    expect(casos.map((c) => c.modelo).sort()).toEqual(sincronizados.sort());
  });

  describe.each(casos.filter((c) => !c.soCarimba))('$modelo', (caso) => {
    it.each([
      ['edição mais nova', { updatedAt: EDICAO_DE_B, deletedAt: null }],
      ['exclusão mais nova', { updatedAt: EDICAO_DE_B, deletedAt: EDICAO_DE_B }],
    ])('%s: o create leva todos os campos, nenhum undefined', async (_nome, relogioDeB) => {
      const { create } = await upsertDeA(caso, relogioDeB);
      expect(obrigatorias(caso.modelo).filter((campo) => create[campo] === undefined)).toEqual([]);
      expect(Object.keys(create).filter((campo) => create[campo] === undefined)).toEqual([]);
    });

    it('a linha fica como B a deixou e é carimbada para voltar ao aparelho A na mesma resposta', async () => {
      const { guardada, create, update } = await upsertDeA(caso, { updatedAt: EDICAO_DE_B, deletedAt: null });
      expect(Object.keys(update).filter((campo) => update[campo] === undefined)).toEqual([]);
      expect(caso.mapear({ ...guardada, ...update })).toEqual(caso.mapear(guardada));
      expect(caso.mapear({ ...guardada, ...create })).toEqual(caso.mapear(guardada));
      expect(update.serverUpdatedAt).toBe(AGORA);
    });
  });

  describe.each(casos.filter((c) => c.soCarimba))('$modelo', (caso) => {
    it.each([
      ['edição mais nova', { updatedAt: EDICAO_DE_B, deletedAt: null }],
      ['exclusão mais nova', { updatedAt: EDICAO_DE_A, deletedAt: EDICAO_DE_B }],
    ])('%s: grava só o carimbo do servidor, nenhum campo de conteúdo', async (_nome, relogioDeB) => {
      const { alvo } = await sincronizarA(caso, relogioDeB);
      expect(alvo.upsert).not.toHaveBeenCalled();
      expect(alvo.updateMany).toHaveBeenCalledTimes(1);
      const { where, data } = alvo.updateMany.mock.calls[0][0];
      expect(data).toEqual({ serverUpdatedAt: AGORA });
      const temDono = Prisma.dmmf.datamodel.models.find((m) => m.name === caso.modelo)!.fields.some((f) => f.name === 'userId');
      expect(where).toEqual(temDono ? { id: 'x1', userId: 'u1' } : { id: 'x1' });
    });
  });

  it('PlanoBloco: a atualização leva só o carimbo do servidor', async () => {
    const { update } = await upsertDeA(casos.find((c) => c.modelo === 'PlanoBloco')!, { updatedAt: EDICAO_DE_B, deletedAt: null });
    expect(update).toEqual({ serverUpdatedAt: AGORA });
  });
});

describe('mesmo id repetido no lote', () => {
  describe.each(casos.filter((c) => c.soCarimba || c.modelo === 'PlanoBloco'))('$modelo', (caso) => {
    it.each([
      ['linha já guardada', [{ ...caso.linha, createdAt: CRIADA, updatedAt: EDICAO_DE_B, deletedAt: null, ...dono }]],
      ['linha nova', []],
    ])('%s: a repetição mais antiga não desfaz a mais nova', async (_nome, guardadas: Linha[]) => {
      const { alvo, ctx } = preparar(caso, guardadas);
      const nova = { ...caso.linha, ...RELOGIO_DE_A, updatedAt: EDICAO_NOVA };
      await caso.aplicar(ctx, [nova, { ...caso.linha, ...RELOGIO_DE_A }]);
      const [final] = await alvo.findMany({ where: { id: 'x1' } });
      expect(caso.mapear(final)).toEqual(caso.mapear(nova));
    });
  });
});
