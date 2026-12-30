import type { PrescricaoRecebida, SessaoPrescritaRecebida, SincronizarSessaoPrescrita } from '@academia/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import { SerieRegistrada } from '../../domain/sessoes/entities/SerieRegistrada';
import { SQLiteExerciseRepository } from '../../infrastructure/exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { SQLiteSerieRegistradaRepository } from '../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSessaoExercicioRepository } from '../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { createTestDatabase } from '../../test/db-setup';
import { SessaoJaAtivaError } from '../sessoes/errors/SessaoJaAtivaError';
import { FinalizarSessaoUseCase } from '../sessoes/use-cases/FinalizarSessaoUseCase';

import { EnviarSessaoPrescritaUseCase } from './EnviarSessaoPrescritaUseCase';
import { IniciarSessaoPrescritaUseCase } from './IniciarSessaoPrescritaUseCase';

const INICIO = '2026-12-30T15:00:00.000Z';
const ficha: PrescricaoRecebida = {
  id: 'ficha', vinculoId: 'vinculo', versao: 3, publicadaEm: INICIO, nome: 'Treino A do personal',
  aluno: { id: 'aluno', nome: 'Aluno' }, autor: { id: 'personal', nome: 'Personal' },
  exercicios: [
    { id: 'ex-catalogo', nome: 'Supino do personal', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 8, cargaKg: 40, descansoSegundos: 90 } },
    { id: 'ex-proprio', nome: 'Remada invertida na argola', tipo: 'reps_only', proprio: true, recomendacao: { series: 2, repeticoes: 12 } },
    { id: 'ex-prancha', nome: 'Prancha', tipo: 'hold', proprio: true, recomendacao: { duracaoSegundos: 45 } },
  ],
};

let db: SQLiteDatabaseClient;
let conectada: boolean;
let agora: number;
let proximoId: number;
let enviadas: SincronizarSessaoPrescrita[];
let offline: PrescricoesOffline;
let sessoes: SQLiteSessaoTreinoRepository;
let exerciciosDaSessao: SQLiteSessaoExercicioRepository;
let series: SQLiteSerieRegistradaRepository;
let exercicios: SQLiteExerciseRepository;
let iniciar: IniciarSessaoPrescritaUseCase;
let finalizar: FinalizarSessaoUseCase;

beforeEach(async () => {
  db = createTestDatabase();
  conectada = true;
  agora = Date.parse(INICIO);
  proximoId = 0;
  enviadas = [];
  const rede = <T,>(valor: () => T) => (conectada ? Promise.resolve(valor()) : Promise.reject(new TypeError('Sem rede')));
  const confirmada = (id: string, corpo: Partial<SessaoPrescritaRecebida>): SessaoPrescritaRecebida =>
    ({ id, ficha, iniciadaEm: INICIO, concluidaEm: null, registros: [], ...corpo });
  offline = new PrescricoesOffline(new SQLitePrescricoesLocais(db), () => 'aluno', () => ({
    recebidas: () => rede(() => [ficha]),
    consultar: () => rede(() => ficha),
    historico: () => rede(() => []),
    iniciar: (_prescricaoId, id) => rede(() => confirmada(id, {})),
    sincronizar: (_prescricaoId, corpo) => rede(() => { enviadas.push(corpo); return confirmada(corpo.id, corpo); }),
  }), () => agora);

  sessoes = new SQLiteSessaoTreinoRepository(db);
  exerciciosDaSessao = new SQLiteSessaoExercicioRepository(db);
  series = new SQLiteSerieRegistradaRepository(db);
  exercicios = new SQLiteExerciseRepository(db);
  await exercicios.save(Exercise.create({
    id: 'ex-catalogo', name: 'Supino reto', groupMuscles: ['Peito'], category: 'Composto', equipment: 'Barra',
    isCustom: false, createdAt: new Date(INICIO),
  }));

  iniciar = new IniciarSessaoPrescritaUseCase({
    prescricoes: offline, sessaoTreinoRepository: sessoes, sessaoExercicioRepository: exerciciosDaSessao,
    exerciseRepository: exercicios, idGenerator: () => `id-${++proximoId}`, now: () => new Date(agora), database: db,
  });
  const enviar = new EnviarSessaoPrescritaUseCase({
    prescricoes: offline, sessaoExercicioRepository: exerciciosDaSessao, serieRegistradaRepository: series, exerciseRepository: exercicios,
  });
  finalizar = new FinalizarSessaoUseCase({
    sessaoTreinoRepository: sessoes, now: () => new Date(agora),
    aoFinalizar: async (sessao) => { await enviar.execute(sessao.id); },
  });
});

async function registrar(sessaoId: string, exercicioId: string, serie: Partial<Parameters<typeof SerieRegistrada.create>[0]>) {
  const alvo = (await exerciciosDaSessao.findBySessaoIdAndExercicioId(sessaoId, exercicioId))!.toPrimitives();
  await series.save(SerieRegistrada.create({ id: `serie-${++proximoId}`, sessaoExercicioId: alvo.id, ordem: proximoId, ...serie }));
}
const pendentes = async () => (await offline.historico('ficha')).filter((s) => s.sincronizacao);

describe('ficha do personal na sessão normal', () => {
  it('iniciar cria uma sessão normal com o nome, os exercícios e as recomendações da ficha', async () => {
    const sessao = await iniciar.execute('ficha');

    expect(sessao).toMatchObject({ treinoId: null, treinoNomeSnapshot: 'Treino A do personal', status: 'em_andamento' });
    expect((await sessoes.findAtiva())?.toPrimitives().id).toBe(sessao.id);
    const itens = (await exerciciosDaSessao.listBySessaoId(sessao.id)).map((e) => e.toPrimitives());
    expect(itens.map((e) => [e.ordem, e.exercicioId, e.nomeSnapshot, e.trackingTypeSnapshot])).toEqual([
      [0, 'ex-catalogo', 'Supino do personal', 'reps_load'],
      [1, 'prescrito-ex-proprio', 'Remada invertida na argola', 'reps_only'],
      [2, 'prescrito-ex-prancha', 'Prancha', 'hold'],
    ]);
    expect(itens[0]).toMatchObject({
      seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 90,
      grupoMuscularSnapshot: 'Peito', metodo: 'normal', realizado: false,
    });
    expect(itens[2]).toMatchObject({ duracaoRecomendadaSegundos: 45, seriesRecomendadas: null });
  });

  it('a sessão normal usa o mesmo id da sessão que o personal recebe', async () => {
    const sessao = await iniciar.execute('ficha');
    await expect(offline.sessaoLocal(sessao.id)).resolves.toMatchObject({ id: sessao.id, concluidaEm: null, ficha: { id: 'ficha', versao: 3 } });
  });

  it('exercício fora do catálogo vira exercício personalizado do aluno, reaproveitado na sessão seguinte', async () => {
    const primeira = await iniciar.execute('ficha');
    const criado = (await exercicios.findById('prescrito-ex-proprio'))!.toPrimitives();
    expect(criado).toMatchObject({ name: 'Remada invertida na argola', isCustom: true, trackingType: 'reps_only', groupMuscles: ['Outros'] });

    await finalizar.execute(primeira.id);
    agora += 86_400_000;
    const segunda = await iniciar.execute('ficha');
    const itens = (await exerciciosDaSessao.listBySessaoId(segunda.id)).map((e) => e.toPrimitives().exercicioId);
    expect(itens).toEqual(['ex-catalogo', 'prescrito-ex-proprio', 'prescrito-ex-prancha']);
  });

  it('exercício com o mesmo nome de um que o aluno já tem usa o do aluno', async () => {
    await exercicios.save(Exercise.create({
      id: 'meu', name: 'Prancha', groupMuscles: ['Abdômen'], category: '', equipment: null, trackingType: 'hold', createdAt: new Date(INICIO),
    }));
    const sessao = await iniciar.execute('ficha');
    const itens = (await exerciciosDaSessao.listBySessaoId(sessao.id)).map((e) => e.toPrimitives());
    expect(itens[2]).toMatchObject({ exercicioId: 'meu', grupoMuscularSnapshot: 'Abdômen' });
    await expect(exercicios.findById('prescrito-ex-prancha')).resolves.toBeNull();
  });

  it('com outra sessão em andamento, recusa sem abrir a sessão do personal', async () => {
    await iniciar.execute('ficha');
    await expect(iniciar.execute('ficha')).rejects.toBeInstanceOf(SessaoJaAtivaError);
    await expect(offline.historico('ficha')).resolves.toHaveLength(1);
  });

  it('finalizar envia ao personal o que foi feito, com os ids da ficha', async () => {
    const sessao = await iniciar.execute('ficha');
    await registrar(sessao.id, 'ex-catalogo', { cargaKg: 40, repeticoes: 8 });
    await registrar(sessao.id, 'ex-catalogo', { cargaKg: 42.5, repeticoes: 6 });
    await registrar(sessao.id, 'prescrito-ex-proprio', { repeticoes: 12, trackingType: 'reps_only' });
    await registrar(sessao.id, 'prescrito-ex-prancha', { duracaoSegundos: 50, trackingType: 'hold' });
    agora += 30 * 60_000;

    await finalizar.execute(sessao.id);
    await offline.sincronizar();

    expect(enviadas).toEqual([{
      id: sessao.id, versao: 3, iniciadaEm: INICIO, concluidaEm: '2026-12-30T15:30:00.000Z',
      registros: [
        { exercicioId: 'ex-catalogo', repeticoes: 8, cargaKg: 40 },
        { exercicioId: 'ex-catalogo', repeticoes: 6, cargaKg: 42.5 },
        { exercicioId: 'ex-proprio', repeticoes: 12 },
        { exercicioId: 'ex-prancha', duracaoSegundos: 50 },
      ],
    }]);
    await expect(pendentes()).resolves.toEqual([]);
  });

  it('sem internet ao finalizar: a sessão fica no aparelho e o resumo sobe quando a rede volta', async () => {
    const sessao = await iniciar.execute('ficha');
    await registrar(sessao.id, 'ex-catalogo', { cargaKg: 40, repeticoes: 8 });
    conectada = false;

    await expect(finalizar.execute(sessao.id)).resolves.toMatchObject({ status: 'finalizada' });
    await offline.sincronizar();
    expect(enviadas).toEqual([]);
    await expect(pendentes()).resolves.toHaveLength(1);

    conectada = true;
    await offline.sincronizar();
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0].registros).toEqual([{ exercicioId: 'ex-catalogo', repeticoes: 8, cargaKg: 40 }]);
    await expect(pendentes()).resolves.toEqual([]);
  });

  it('iniciar sem internet funciona com a ficha já guardada no aparelho', async () => {
    await offline.recebidas();
    conectada = false;
    const sessao = await iniciar.execute('ficha');
    await expect(exerciciosDaSessao.listBySessaoId(sessao.id)).resolves.toHaveLength(3);
  });

  it('sessão finalizada sem nenhuma série não envia nada ao personal', async () => {
    const sessao = await iniciar.execute('ficha');
    await finalizar.execute(sessao.id);
    await offline.sincronizar();
    expect(enviadas).toEqual([]);
    await expect(offline.sessaoLocal(sessao.id)).resolves.toMatchObject({ concluidaEm: null });
  });

  it('sessão que ficou aberta (finalizada sem séries) não impede a seguinte nem deixa resto', async () => {
    const primeira = await iniciar.execute('ficha');
    await finalizar.execute(primeira.id);
    agora += 86_400_000;

    const segunda = await iniciar.execute('ficha');
    await expect(offline.sessaoLocal(primeira.id)).resolves.toBeNull();
    await expect(offline.historico('ficha')).resolves.toEqual([expect.objectContaining({ id: segunda.id })]);
  });
});

describe('finalizar uma sessão', () => {
  it('sessão que não veio de ficha do personal não tem o que enviar', async () => {
    const enviar = new EnviarSessaoPrescritaUseCase({
      prescricoes: offline, sessaoExercicioRepository: exerciciosDaSessao, serieRegistradaRepository: series, exerciseRepository: exercicios,
    });
    await expect(enviar.execute('sessao-de-ficha-propria')).resolves.toBe('nao-prescrita');
  });

  it('falha ao enviar o resumo não desfaz a finalização e é registrada', async () => {
    const sessao = await iniciar.execute('ficha');
    const registrarErro = vi.fn();
    const quebrado = new FinalizarSessaoUseCase({
      sessaoTreinoRepository: sessoes, now: () => new Date(agora),
      aoFinalizar: async () => { throw new Error('falhou'); }, registrarErro,
    });

    await expect(quebrado.execute(sessao.id)).resolves.toMatchObject({ status: 'finalizada' });
    expect(registrarErro).toHaveBeenCalledWith(expect.objectContaining({ message: 'falhou' }));
    await expect(sessoes.findAtiva()).resolves.toBeNull();
  });
});
