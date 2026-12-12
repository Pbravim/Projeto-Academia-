import type { DiaPlanoConectado } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { diaSemanaHoje } from '../../domain/plano/entities/DiaSemana';
import { SqliteDashboardRepository } from '../../infrastructure/dashboard/SqliteDashboardRepository';
import { migrations } from '../../infrastructure/persistence/sqlite/migrations';
import { SQLitePlanoSemanalRepository } from '../../infrastructure/plano/SQLitePlanoSemanalRepository';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { NotAuthenticatedError } from '../auth/AuthSession';
import { SugerirTreinoUseCase } from '../sessoes/use-cases/SugerirTreinoUseCase';

import { PropostasPlano } from './PropostasPlano';

describe('Aplicação de propostas ao plano semanal local', () => {
  it('mantém o plano existente após a migração e respeita o descanso ao sugerir treino', async () => {
    const versaoAnterior = migrations.findIndex((sql) => sql.includes('CREATE TABLE dias_plano_conectado'));
    expect(versaoAnterior).toBeGreaterThan(0);
    const db = createTestDatabaseAtVersion(versaoAnterior);
    const hoje = diaSemanaHoje();
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at)
      VALUES ('proprio', 'Treino próprio', '2026-12-01', '2026-12-01')`);
    await db.run(`INSERT INTO exercises
      (id, name, normalized_name, group_muscle, category, equipment, load_unit, is_custom, created_at, updated_at)
      VALUES ('supino', 'Supino', 'supino', 'Peito', 'Composto', 'Barra', 'kg', 0, '2026-12-01', '2026-12-01')`);
    await db.run(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem)
      VALUES ('serie-propria', 'proprio', 'supino', 1)`);
    await new SQLitePlanoSemanalRepository(db).setDia(hoje, 'proprio');
    for (const migracao of migrations.slice(versaoAnterior)) await db.exec(migracao);

    const conta = 'aluno';
    const planoRepository = new SQLitePlanoSemanalRepository(db, () => conta);
    const dashboardRepository = new SqliteDashboardRepository(db);
    const sugerir = new SugerirTreinoUseCase({ dashboardRepository, planoRepository });
    expect(await sugerir.execute()).toMatchObject({ treino: { id: 'proprio' }, fonte: 'plano' });

    await planoRepository.aplicarDia(conta, { dia: hoje, prescricaoId: null, nome: null });
    expect(await sugerir.execute()).toBeNull();
    expect(await planoRepository.getPlano()).toMatchObject({ [hoje]: 'proprio' });
  });

  it('substitui apenas o dia selecionado, mantém o descanso e isola as escolhas por conta', async () => {
    let conta = 'aluno-a';
    const db = createTestDatabase();
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('proprio', 'Treino próprio', '2026-12-01', '2026-12-01')`);
    const repo = new SQLitePlanoSemanalRepository(db, () => conta);
    const aplicar = vi.fn(async (id: string, dia: DiaPlanoConectado['dia']): Promise<DiaPlanoConectado> => ({
      dia, prescricaoId: dia === 'ter' ? null : `ficha-${id}`, nome: dia === 'ter' ? null : `Treino ${id}`,
    }));
    const propostas = new PropostasPlano(() => conta, () => ({ propostasRecebidas: async () => [], aplicarDiaProposto: aplicar }), repo);

    await repo.setDia('ter', 'proprio');
    await repo.setDia('qua', 'proprio');
    await propostas.aplicar('personal-a', 'seg');
    await propostas.aplicar('personal-a', 'ter');
    await propostas.aplicar('personal-b', 'seg');

    const dias = {
      seg: { dia: 'seg', prescricaoId: 'ficha-personal-b', nome: 'Treino personal-b' },
      ter: { dia: 'ter', prescricaoId: null, nome: null },
    };
    const reaberto = new SQLitePlanoSemanalRepository(db, () => conta);
    expect(await reaberto.getDiasConectados()).toEqual(dias);
    expect(await repo.getPlano()).toMatchObject({ ter: 'proprio', qua: 'proprio' });
    expect(aplicar).toHaveBeenLastCalledWith('personal-b', 'seg');

    conta = 'aluno-b';
    expect(await repo.getDiasConectados()).toEqual({});
    conta = 'aluno-a';
    expect(await repo.getDiasConectados()).toEqual(dias);
    await repo.setDia('seg', 'proprio');
    expect(await repo.getDiasConectados()).toEqual({ ter: dias.ter });
    expect(await repo.getPlano()).toMatchObject({ seg: 'proprio', qua: 'proprio' });
  });

  it('descarta a resposta de aplicação quando a sessão troca de conta durante a consulta', async () => {
    let conta = 'aluno-a';
    const plano = { aplicarDia: vi.fn() };
    const propostas = new PropostasPlano(() => conta, () => ({
      propostasRecebidas: async () => [],
      aplicarDiaProposto: async (_, dia) => {
        conta = 'aluno-b';
        return { dia, prescricaoId: null, nome: null };
      },
    }), plano);

    await expect(propostas.aplicar('proposta', 'seg')).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(plano.aplicarDia).not.toHaveBeenCalled();
  });
});
