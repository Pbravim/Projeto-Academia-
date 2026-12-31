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
// sincroniza, a linha guardada vence e é ela que vai para o upsert. O Prisma valida o `create` mesmo
// quando vai atualizar, então a linha guardada precisa estar inteira.

type Linha = Record<string, any>;

const CRIADA = '2026-12-30T09:00:00.000Z';
const EDICAO_DE_A = '2026-12-30T10:00:00.000Z';
const EDICAO_DE_B = '2026-12-30T11:00:00.000Z';
const AGORA = new Date('2026-12-30T12:00:00.000Z');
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
    upsert: jest.fn(),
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
}

const dono = { userId: 'u1' };
const alvos = { duracaoRecomendadaSegundos: 60, distanciaRecomendadaMetros: 500, intensidadeRecomendada: 7 };
const prescricao = {
  seriesRecomendadas: 4, execucoesRecomendadas: 8, execucoesMaximas: 12, rirAlvo: 2, cargaPadrao: 50,
  tempoDescansoSegundos: 90, metodo: 'bi_set', grupoId: 'g1', ...alvos,
};

const casos: Caso[] = [
  { modelo: 'RegistroPeso', aplicar: applyRegistrosPeso, mapear: mapRegistroPeso,
    linha: { id: 'x1', pesoKg: 80.5, dataRegistro: CRIADA, observacao: 'de B' } },
  { modelo: 'SessaoTreino', aplicar: applySessaoTreinos, mapear: mapSessaoTreino,
    pais: { treino: [{ id: 't1', ...dono }] },
    linha: { id: 'x1', treinoId: 't1', treinoNomeSnapshot: 'Treino de B', dataHoraInicio: CRIADA, dataHoraFim: EDICAO_DE_B,
      status: 'finalizada', arquivado: true } },
  { modelo: 'SessaoExercicio', aplicar: applySessaoExercicios, mapear: mapSessaoExercicio,
    pais: { sessaoTreino: [{ id: 's1', ...dono }] },
    linha: { id: 'x1', sessaoTreinoId: 's1', exercicioId: 'e1', ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito',
      categoriaSnapshot: 'Composto', equipamentoSnapshot: 'Barra', musculoAlvoSnapshot: '["Peitoral"]', nomeOriginalSnapshot: 'Crucifixo',
      movementPatternSnapshot: 'Horizontal Push', realizado: true, substituidoPorExercicioId: 'e2', substituicaoMotivo: 'equipamento',
      trackingTypeSnapshot: 'reps_load', ...prescricao } },
  { modelo: 'SerieRegistrada', aplicar: applySeriesRegistradas, mapear: mapSerieRegistrada,
    pais: { sessaoExercicio: [{ id: 'se1' }] },
    linha: { id: 'x1', sessaoExercicioId: 'se1', tipoSerie: 'normal', ordem: 2, cargaKg: 60, repeticoes: 8, duracaoSegundos: 30,
      distanciaMetros: 100, intensidade: 6, observacao: 'de B' } },
  { modelo: 'SerieSegmento', aplicar: applySerieSegmentos, mapear: mapSerieSegmento,
    pais: { serieRegistrada: [{ id: 'sr1' }] },
    linha: { id: 'x1', serieId: 'sr1', ordem: 2, cargaKg: 40, repeticoes: 6, descansoSegundos: 15 } },
  { modelo: 'TreinoExercicio', aplicar: applyTreinoExercicios, mapear: mapTreinoExercicio,
    pais: { treino: [{ id: 't1', ...dono }] },
    linha: { id: 'x1', treinoId: 't1', exercicioId: 'e1', ordem: 3, ...prescricao } },
  { modelo: 'Exercise', aplicar: applyExercises, mapear: mapExercise,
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

async function sincronizarA({ modelo, aplicar, linha, pais = {} }: Caso, relogioDeB: Linha) {
  const guardada = { ...linha, createdAt: CRIADA, ...relogioDeB, ...dono };
  const alvo = tabela([guardada]);
  const tx = {
    ...Object.fromEntries(Object.entries(pais).map(([nome, linhas]) => [nome, tabela(linhas)])),
    [nomeDaTabela(modelo)]: alvo,
  };
  const ctx = { tx, userId: 'u1', now: AGORA, log: { warn: jest.fn() } } as unknown as ApplyCtx;
  await aplicar(ctx, [{ ...linha, createdAt: CRIADA, updatedAt: EDICAO_DE_A, deletedAt: null }]);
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

  describe.each(casos)('$modelo', (caso) => {
    it.each([
      ['edição mais nova', { updatedAt: EDICAO_DE_B, deletedAt: null }],
      ['exclusão mais nova', { updatedAt: EDICAO_DE_B, deletedAt: EDICAO_DE_B }],
    ])('%s: o create leva todos os campos, nenhum undefined', async (_nome, relogioDeB) => {
      const { create } = await sincronizarA(caso, relogioDeB);
      expect(obrigatorias(caso.modelo).filter((campo) => create[campo] === undefined)).toEqual([]);
      expect(Object.keys(create).filter((campo) => create[campo] === undefined)).toEqual([]);
    });

    it('a linha fica como B a deixou e é carimbada para voltar ao aparelho A na mesma resposta', async () => {
      const { guardada, create, update } = await sincronizarA(caso, { updatedAt: EDICAO_DE_B, deletedAt: null });
      expect(Object.keys(update).filter((campo) => update[campo] === undefined)).toEqual([]);
      expect(caso.mapear({ ...guardada, ...update })).toEqual(caso.mapear(guardada));
      expect(caso.mapear({ ...guardada, ...create })).toEqual(caso.mapear(guardada));
      expect(update.serverUpdatedAt).toBe(AGORA);
    });
  });
});
