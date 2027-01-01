import { describe, expect, it, vi } from 'vitest';

import type { DashboardRepository } from '../../../domain/dashboard/repositories/DashboardRepository';
import { DIAS_SEMANA, diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { PlanoSemanalRepository } from '../../../domain/plano/repositories/PlanoSemanalRepository';

import { SugerirTreinoUseCase } from './SugerirTreinoUseCase';

const daRotacao = { id: 't9', name: 'Upper A', objetivo: null, createdAt: '', updatedAt: '', ultimaSessao: null };
const outroDia = DIAS_SEMANA.find((dia) => dia !== diaSemanaHoje())!;
const semana = (dias: Record<string, string>) => Object.fromEntries(DIAS_SEMANA.map((dia) => [dia, dias[dia] ?? null]));

function sugerir(plano: Record<string, string>, conectados: Record<string, unknown> = {}) {
  return new SugerirTreinoUseCase({
    dashboardRepository: {
      findSugestaoRotacao: vi.fn(async () => daRotacao), findTreinoComUltimaSessao: vi.fn(async () => null),
    } as unknown as DashboardRepository,
    planoRepository: {
      getPlano: async () => semana(plano), getDiasConectados: async () => conectados,
    } as unknown as PlanoSemanalRepository,
  }).execute();
}

describe('SugerirTreinoUseCase: dia de descanso', () => {
  it('com a semana montada e hoje livre, hoje é descanso: não sugere treino', async () => {
    expect(await sugerir({ [outroDia]: 't1' })).toBeNull();
  });

  it('a semana montada só com fichas do personal também vale', async () => {
    expect(await sugerir({}, { [outroDia]: { nome: 'Ficha' } })).toBeNull();
  });

  it('sem nenhum dia montado, a sugestão por rotação continua', async () => {
    expect(await sugerir({})).toMatchObject({ treino: { id: 't9' }, fonte: 'rotacao' });
  });
});
