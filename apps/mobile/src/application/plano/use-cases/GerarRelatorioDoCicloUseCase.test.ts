import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MedidaCorporal } from '../../../domain/medidas/medidas';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import type { Plano } from '../../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { SQLiteDatabaseClient } from '../../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteTreinosDoCicloRepository } from '../../../infrastructure/plano/SQLiteTreinosDoCicloRepository';
import { createTestDatabase } from '../../../test/db-setup';

import { type GerarRelatorioDoCicloDependencies, GerarRelatorioDoCicloUseCase } from './GerarRelatorioDoCicloUseCase';

// Segunda, quarta e sexta, por 8 semanas a partir de segunda 7/9/2026.
const SEMANA: PlanoSemanal = { seg: 't1', ter: null, qua: 't1', qui: null, sex: 't1', sab: null, dom: null };
const PLANO: Plano = {
  id: 'p', nome: 'Ciclo', dataInicio: '2026-09-07', blocoAplicadoId: 'a',
  blocos: [{ id: 'a', nome: 'Base', ordem: 0, objetivo: 'hipertrofia', semanas: 8, regra: 'dupla' }],
};
/** Instante local do dia `n` do ciclo (0 = primeiro dia). */
const dia = (n: number, hora = 18) => new Date(2026, 8, 7 + n, hora);

let db: SQLiteDatabaseClient;

async function sessao(id: string, quando: Date, opcoes: { status?: string; arquivado?: number; apagada?: boolean } = {}) {
  const iso = quando.toISOString();
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, arquivado, deleted_at, updated_at, dirty)
     VALUES (?, NULL, 'Treino', ?, ?, ?, ?, ?, 0)`,
    [id, iso, opcoes.status ?? 'finalizada', opcoes.arquivado ?? 0, opcoes.apagada ? iso : null, iso],
  );
}

async function serie(sessaoId: string, exercicioId: string, grupo: string, cargaKg: number | null, repeticoes: number | null = 8) {
  const se = `se-${sessaoId}-${exercicioId}`;
  await db.run(
    `INSERT OR IGNORE INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES (?, ?, ?, 1, ?, ?, 'Composto', '2026-09-07T00:00:00.000Z', 0)`,
    [se, sessaoId, exercicioId, `Exercício ${exercicioId}`, grupo],
  );
  const { n } = (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM series_registradas WHERE sessao_exercicio_id = ?', [se]))!;
  await db.run(
    `INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, carga_kg, repeticoes, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, '2026-09-07T00:00:00.000Z', 0)`,
    [`${se}-${n + 1}`, se, n + 1, cargaKg, repeticoes],
  );
}

function montar(parte: Partial<GerarRelatorioDoCicloDependencies> = {}) {
  const deps: GerarRelatorioDoCicloDependencies = {
    planoRepository: { getAtivo: vi.fn(async () => PLANO), getSemanaDoBloco: vi.fn(async () => SEMANA) },
    treinosDoCiclo: new SQLiteTreinosDoCicloRepository(db),
    registroPesoRepository: { list: async () => [] },
    medidaRepository: { list: async () => [] },
    perfil: { ler: async () => null },
    fotos: { listar: async () => [] },
    now: () => dia(70),
    ...parte,
  };
  return { deps, useCase: new GerarRelatorioDoCicloUseCase(deps) };
}

beforeEach(() => {
  db = createTestDatabase();
});

describe('GerarRelatorioDoCicloUseCase', () => {
  it('conta todas as sessões do ciclo, não só as 10 últimas de cada exercício', async () => {
    // 24 treinos previstos e feitos, com o supino subindo de 50 para 73 kg.
    let n = 0;
    for (let semana = 0; semana < 8; semana++) {
      for (const deslocamento of [0, 2, 4]) {
        const id = `s${n}`;
        await sessao(id, dia(semana * 7 + deslocamento));
        await serie(id, 'supino', 'Peito', 50 + n);
        n += 1;
      }
    }
    // Depois do fim do ciclo: mais treinos, que não podem entrar nem empurrar os do ciclo para fora.
    for (let extra = 0; extra < 12; extra++) {
      await sessao(`depois${extra}`, dia(56 + extra));
      await serie(`depois${extra}`, 'supino', 'Peito', 100);
    }

    const r = (await montar().useCase.execute())!;
    expect(r.estado).toBe('encerrado');
    expect(r.aderencia).toEqual({ feitos: 24, previstos: 24, cumpridos: 24, percentual: 100 });
    expect(r.semanas.map((s) => s.feitos)).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
    expect(r.totalSeries).toBe(24);
    expect(r.volume).toEqual([{ grupo: 'Peito', series: 24 }]);
    expect(r.cargas).toEqual([{ exercicioId: 'supino', nome: 'Exercício supino', primeiraKg: 50, melhorKg: 73, sessoes: 24 }]);
  });

  it('treino sem carga (cardio, isometria, só repetições) conta como dia treinado', async () => {
    await sessao('cardio', dia(0));
    await serie('cardio', 'esteira', 'Cardio', null, null);
    await sessao('prancha', dia(2));
    await serie('prancha', 'prancha', 'Abdomen', null, 30);
    await sessao('vazia', dia(4));

    const r = (await montar({ now: () => dia(6) }).useCase.execute())!;
    expect(r.semanas[0]).toMatchObject({ feitos: 3, previstos: 3, percentual: 100 });
    expect([r.totalSeries, r.cargas]).toEqual([0, []]);
  });

  it('ignora sessão em andamento, arquivada, apagada e anterior ao ciclo', async () => {
    await sessao('aberta', dia(0), { status: 'em-andamento' });
    await sessao('arquivada', dia(2), { arquivado: 1 });
    await serie('arquivada', 'supino', 'Peito', 80);
    await sessao('apagada', dia(4), { apagada: true });
    await sessao('antes', dia(-1, 23));
    await serie('antes', 'supino', 'Peito', 80);
    await sessao('valida', dia(0, 0));
    await serie('valida', 'supino', 'Peito', 60);

    const r = (await montar({ now: () => dia(6) }).useCase.execute())!;
    expect(r.aderencia.feitos).toBe(1);
    expect(r.cargas).toEqual([{ exercicioId: 'supino', nome: 'Exercício supino', primeiraKg: 60, melhorKg: 60, sessoes: 1 }]);
  });

  it('dia com ficha do personal conta como previsto na semana em uso, sem alterar a semana guardada', async () => {
    const guardada: PlanoSemanal = { ...SEMANA };
    const { useCase } = montar({
      now: () => dia(6),
      planoRepository: { getAtivo: async () => PLANO, getSemanaDoBloco: async () => guardada },
      diasConectados: async () => ({
        ter: { dia: 'ter', prescricaoId: 'x', nome: 'Ficha do personal' } as never,
        qui: { dia: 'qui', prescricaoId: 'y', nome: 'Retirada', aguardandoSubstituicao: 'retirada' } as never,
        seg: { dia: 'seg', prescricaoId: 'z', nome: 'Já previsto' } as never,
      }),
    });
    const r = (await useCase.execute())!;
    // seg, qua, sex da semana modelo + terça do personal; quinta aguarda substituição e não conta.
    expect(r.semanas[0].previstos).toBe(4);
    expect(guardada).toEqual(SEMANA);

    const falhou = montar({ now: () => dia(6), diasConectados: async () => { throw new Error('offline'); } });
    expect((await falhou.useCase.execute())!.semanas[0].previstos).toBe(3);
  });

  it('junta peso, medidas e fotos do início e do fim', async () => {
    const { useCase } = montar({
      registroPesoRepository: {
        list: async () => [RegistroPeso.create({ id: 'p1', pesoKg: 82, dataRegistro: dia(0, 8) }), RegistroPeso.create({ id: 'p2', pesoKg: 80, dataRegistro: dia(54, 8) })],
      },
      medidaRepository: { list: async () => [MedidaCorporal.create({ id: 'm1', dataRegistro: dia(1, 8), valores: { 'circ.cintura': 90 }, agora: dia(70) })] },
      fotos: { listar: async () => [{ data: '2026-09-07', pose: 'frente', uri: 'a' }, { data: '2026-11-01', pose: 'frente', uri: 'b' }] },
    });
    const r = (await useCase.execute())!;
    expect(r.medidas.map((m) => m.chave)).toEqual(['peso', 'circ.cintura']);
    expect(r.medidas[0]).toMatchObject({ inicial: { valor: 82 }, final: { valor: 80 } });
    expect(r.fotos).toHaveLength(1);
  });

  it('sem plano, ou com plano sem data de início, não há relatório nem leitura à toa', async () => {
    const semPlano = montar({ planoRepository: { getAtivo: async () => null, getSemanaDoBloco: vi.fn() } });
    await expect(semPlano.useCase.execute()).resolves.toBeNull();

    const desde = vi.fn();
    const semData = montar({ planoRepository: { getAtivo: async () => ({ ...PLANO, dataInicio: null }), getSemanaDoBloco: vi.fn() }, treinosDoCiclo: { desde } });
    await expect(semData.useCase.execute()).resolves.toBeNull();
    expect(semData.deps.planoRepository.getSemanaDoBloco).not.toHaveBeenCalled();
    expect(desde).not.toHaveBeenCalled();
  });

  it('falha ao ler peso, medidas, perfil ou fotos não derruba o relatório de treino', async () => {
    await sessao('s', dia(0));
    await serie('s', 'supino', 'Peito', 50);
    const falha = async () => { throw new Error('indisponível'); };
    const { useCase } = montar({ registroPesoRepository: { list: falha }, medidaRepository: { list: falha }, perfil: { ler: falha }, fotos: { listar: falha } });
    const r = (await useCase.execute())!;
    expect(r.totalSeries).toBe(1);
    expect([r.medidas, r.fotos]).toEqual([[], []]);
  });

  it('falha ao ler os treinos sobe para a tela avisar', async () => {
    const { useCase } = montar({ treinosDoCiclo: { desde: async () => { throw new Error('banco fechado'); } } });
    await expect(useCase.execute()).rejects.toThrow('banco fechado');
  });
});
