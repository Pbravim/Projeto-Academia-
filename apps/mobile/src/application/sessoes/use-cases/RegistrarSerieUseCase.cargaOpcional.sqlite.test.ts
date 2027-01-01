/// <reference types="vite/client" />
import { beforeEach, describe, expect, it } from 'vitest';

import { IDS_COM_CARGA_OPCIONAL } from '../../../domain/exercises/cargaOpcional';
import { SessaoExercicio } from '../../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino } from '../../../domain/sessoes/entities/SessaoTreino';
import { SessaoValidationError } from '../../../domain/sessoes/errors/SessaoValidationError';
import type { SeedFile } from '../../../infrastructure/exercises/ExerciseSeedLoader';
import { SQLiteHistoricoRepository } from '../../../infrastructure/historico/SQLiteHistoricoRepository';
import type { SQLiteDatabaseClient } from '../../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteSerieRegistradaRepository } from '../../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../../../infrastructure/sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../../../infrastructure/treinos/SQLiteTreinoExercicioRepository';
import { createTestDatabase } from '../../../test/db-setup';
import { buildHistoricoExercicioViewModel } from '../../../ui/historico/presenters/buildHistoricoExercicioViewModel';
import { formatSerieMetric } from '../../../ui/sessao/presenters/segmentosPresentation';

import { RegistrarSerieUseCase } from './RegistrarSerieUseCase';
import { SugerirProgressaoUseCase } from './SugerirProgressaoUseCase';

/** #286: exercícios de reabilitação aceitam carga sem exigi-la. */

const PUNHO = 'seed-ex-284';
const SO_CORPO = 'seed-ex-269';

const modulos = import.meta.glob('../../../infrastructure/exercises/seeds/*.json', { eager: true }) as Record<string, { default: SeedFile }>;
const catalogo = Object.values(modulos).flatMap((m) => m.default.exercises ?? []);

let db: SQLiteDatabaseClient;
let useCase: RegistrarSerieUseCase;
let series: SQLiteSerieRegistradaRepository;
let exerciciosDaSessao: SQLiteSessaoExercicioRepository;
let sessoes: SQLiteSessaoTreinoRepository;

async function criarExercicioNaSessao(id: string, exercicioId: string, trackingTypeSnapshot = 'reps_only') {
  await db.run(
    `INSERT OR IGNORE INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at)
     VALUES (?, ?, ?, 'Reabilitacao', 'Rehabilitation', 'kg', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    [exercicioId, exercicioId, exercicioId],
  );
  await exerciciosDaSessao.save(SessaoExercicio.create({
    id, sessaoTreinoId: 's1', exercicioId, ordem: 1, nomeSnapshot: exercicioId, grupoMuscularSnapshot: 'Reabilitacao',
    categoriaSnapshot: 'Rehabilitation', equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null,
    realizado: false, seriesRecomendadas: null, execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: null,
    metodo: 'normal', grupoId: null, trackingTypeSnapshot, duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null,
    substituicaoMotivo: null, nomeOriginalSnapshot: null,
  }));
}

const finalizar = () => db.run(`UPDATE sessao_treinos SET status = 'finalizada', data_hora_fim = '2026-12-01T11:00:00.000Z' WHERE id = 's1'`);
const cargaPadrao = async (id: string) => (await exerciciosDaSessao.findById(id))?.toPrimitives().cargaPadrao;

beforeEach(async () => {
  db = createTestDatabase();
  sessoes = new SQLiteSessaoTreinoRepository(db);
  exerciciosDaSessao = new SQLiteSessaoExercicioRepository(db);
  series = new SQLiteSerieRegistradaRepository(db);
  let n = 0;
  useCase = new RegistrarSerieUseCase({
    sessaoTreinoRepository: sessoes,
    sessaoExercicioRepository: exerciciosDaSessao,
    serieRegistradaRepository: series,
    serieSegmentoRepository: new SQLiteSerieSegmentoRepository(db),
    treinoExercicioRepository: new SQLiteTreinoExercicioRepository(db),
    idGenerator: () => `serie-${++n}`,
  });
  await sessoes.save(SessaoTreino.create({ id: 's1', treinoId: null, treinoNomeSnapshot: 'Livre', dataHoraInicio: new Date('2026-12-01T10:00:00.000Z') }));
});

describe('lista de exercícios com carga opcional', () => {
  it('só contém exercícios do catálogo que continuam reps_only ou hold', () => {
    for (const id of IDS_COM_CARGA_OPCIONAL) {
      expect(['reps_only', 'hold'], id).toContain(catalogo.find((e) => e.id === id)?.tracking_type);
    }
  });

  it('inclui extensão e flexão de punho e deixa de fora o que é só peso corporal', () => {
    for (const id of ['seed-ex-281', 'seed-ex-282', 'seed-ex-284', 'seed-ex-285']) expect(IDS_COM_CARGA_OPCIONAL.has(id)).toBe(true);
    const corporais = catalogo.filter((e) => e.primary_equipment === 'Bodyweight').map((e) => e.id);
    expect(corporais.length).toBeGreaterThan(0);
    expect(corporais.filter((id) => IDS_COM_CARGA_OPCIONAL.has(id))).toEqual([]);
  });
});

describe('registro de série com carga opcional', () => {
  it('punho guarda a carga informada e leva a carga para a próxima vez', async () => {
    await criarExercicioNaSessao('se1', PUNHO);

    const serie = await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 2.5 });

    expect(serie).toMatchObject({ repeticoes: 12, cargaKg: 2.5 });
    expect(await cargaPadrao('se1')).toBe(2.5);
  });

  it.each([undefined, 0])('sem carga (%s) continua válida e grava null', async (cargaKg) => {
    await criarExercicioNaSessao('se1', PUNHO);

    const serie = await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg });

    expect(serie.cargaKg).toBeNull();
    expect(await cargaPadrao('se1')).toBeNull();
    expect(formatSerieMetric(serie, 'reps_only')).toBe('12 reps');
  });

  it('recusa carga negativa', async () => {
    await criarExercicioNaSessao('se1', PUNHO);

    await expect(useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: -1 })).rejects.toThrow(SessaoValidationError);
  });

  it('exercício só de peso corporal não guarda carga, mesmo que chegue uma', async () => {
    await criarExercicioNaSessao('se1', SO_CORPO);

    const serie = await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 5 });

    expect(serie.cargaKg).toBeNull();
    expect(await cargaPadrao('se1')).toBeNull();
  });

  it('hold com kettlebell aceita carga e mostra junto da duração', async () => {
    await criarExercicioNaSessao('se1', 'seed-ex-257', 'hold');

    const serie = await useCase.execute({ sessaoExercicioId: 'se1', duracaoSegundos: 30, cargaKg: 8 });

    expect(serie.cargaKg).toBe(8);
    expect(formatSerieMetric(serie, 'hold')).toContain('8 kg');
  });
});

describe('histórico', () => {
  it('série antiga sem carga continua na sessão e não vira "0 kg" no histórico do exercício', async () => {
    await criarExercicioNaSessao('se1', PUNHO);
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 15 });
    await finalizar();
    const historico = new SQLiteHistoricoRepository(db);

    const [antiga] = await series.listBySessaoExercicioId('se1');
    expect(antiga.toPrimitives()).toMatchObject({ repeticoes: 15, cargaKg: null });
    expect((await historico.getHistoricoExercicio(PUNHO))[0].series).toEqual([]);
    expect(await historico.getUltimaExecucaoValida(PUNHO)).toBeNull();
    expect((await historico.getUltimasExecucoesValidas()).has(PUNHO)).toBe(false);
  });

  it('série com carga aparece como última execução e nos recordes', async () => {
    await criarExercicioNaSessao('se1', PUNHO);
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 3 });
    await finalizar();
    const historico = new SQLiteHistoricoRepository(db);

    expect(await historico.getUltimaExecucaoValida(PUNHO)).toMatchObject({ cargaKg: 3, repeticoes: 12 });
    expect((await historico.getHistoricoExercicio(PUNHO))[0].series).toHaveLength(1);
  });

  it('mistura com e sem carga aparece inteira na tela, e só a série com carga entra nas contas', async () => {
    await criarExercicioNaSessao('se1', PUNHO);
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 15 });
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 2 });
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 2 });
    await finalizar();
    const historico = new SQLiteHistoricoRepository(db);

    const execucoes = await historico.getHistoricoExercicio(PUNHO);
    const [linha] = buildHistoricoExercicioViewModel('Punho', execucoes, 'pt-BR').sessionRows;

    expect(linha.sets.map((s) => s.degrausLabel ?? `${s.cargaLabel} kg × ${s.repsLabel}`)).toEqual(['15 reps', '2 kg × 12', '2 kg × 12']);
    expect(linha.setsCountLabel).toContain('3');
    expect(linha.volumeLabel).toBe('48 kg');
    expect(execucoes[0].series).toHaveLength(2);
    expect((await historico.getHistoricoExercicios([PUNHO])).get(PUNHO)).toEqual(execucoes);
  });

  it.each([
    ['reps_only', PUNHO, { repeticoes: 15 }, '15 reps'],
    ['hold', 'seed-ex-257', { duracaoSegundos: 30 }, '30s'],
    ['hold', 'seed-ex-257', { duracaoSegundos: 30, cargaKg: 8 }, '30s · 8 kg'],
  ])('sessão só de %s fora das contas mostra a série, sem volume nem 1RM (%#)', async (tipo, exercicioId, entrada, texto) => {
    await criarExercicioNaSessao('se1', exercicioId, tipo);
    await useCase.execute({ sessaoExercicioId: 'se1', ...entrada });
    await finalizar();

    const execucoes = await new SQLiteHistoricoRepository(db).getHistoricoExercicio(exercicioId);
    const vm = buildHistoricoExercicioViewModel('X', execucoes, 'pt-BR');

    expect(execucoes[0].series).toEqual([]);
    expect(vm.sessionRows[0]).toMatchObject({ volumeLabel: null, ormLabel: null });
    expect(vm.sessionRows[0].sets.map((s) => s.degrausLabel)).toEqual([texto]);
    expect(vm.rm1ChartPoints).toEqual([]);
  });
});

describe('sugestão de progressão', () => {
  it.each(['reps_only', undefined])('punho com 1 kg × 15 em duas sessões não recebe "+2,5 kg" (tipo %s)', async (trackingType) => {
    await criarExercicioNaSessao('se1', PUNHO);
    await useCase.execute({ sessaoExercicioId: 'se1', repeticoes: 15, cargaKg: 1 });
    await finalizar();
    await sessoes.save(SessaoTreino.create({ id: 's2', treinoId: null, treinoNomeSnapshot: 'Livre', dataHoraInicio: new Date('2026-12-02T10:00:00.000Z') }));
    await db.run(`INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot)
      VALUES ('se2', 's2', ?, 1, 'Punho', 'Reabilitacao', 'Rehabilitation')`, [PUNHO]);
    await db.run(`INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes) VALUES ('sr2', 'se2', 'valida', 1, 1, 15)`);
    await db.run(`UPDATE sessao_treinos SET status = 'finalizada', data_hora_fim = '2026-12-02T11:00:00.000Z' WHERE id = 's2'`);
    const sugerir = new SugerirProgressaoUseCase({ historicoRepository: new SQLiteHistoricoRepository(db) });
    const input = { exercicioId: PUNHO, execucoesRecomendadas: 15, cargaPadrao: 1, trackingType };

    expect(await sugerir.execute(input)).toBeNull();
    expect((await sugerir.executeLote([input])).get(PUNHO)).toBeNull();
  });
});
