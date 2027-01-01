import { describe, expect, it } from 'vitest';

import type { DashboardRepository } from '../../../domain/dashboard/repositories/DashboardRepository';
import { DIAS_SEMANA, diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { PlanoSemanalRepository } from '../../../domain/plano/repositories/PlanoSemanalRepository';

import { SugerirTreinoUseCase } from './SugerirTreinoUseCase';

const linha = (id: string) => ({ id, name: id, objetivo: null, createdAt: '', updatedAt: '', ultimaSessao: null });
const hoje = diaSemanaHoje();
const [outroDia, maisUmDia] = DIAS_SEMANA.filter((dia) => dia !== hoje);
const semana = (dias: Record<string, string>) => Object.fromEntries(DIAS_SEMANA.map((dia) => [dia, dias[dia] ?? null]));

/** O repositório não devolve treino arquivado nem apagado. */
async function consultar(plano: Record<string, string>, { conectados = {} as Record<string, unknown>, arquivados = [] as string[] } = {}) {
  const useCase = new SugerirTreinoUseCase({
    dashboardRepository: {
      findSugestaoRotacao: async () => linha('rotacao'),
      findTreinoComUltimaSessao: async (id: string) => (arquivados.includes(id) ? null : linha(id)),
    } as unknown as DashboardRepository,
    planoRepository: {
      getPlano: async () => semana(plano), getDiasConectados: async () => conectados,
    } as unknown as PlanoSemanalRepository,
  });
  return { sugerido: (await useCase.execute())?.treino.id ?? null, descanso: await useCase.hojeEhDescanso() };
}

describe('SugerirTreinoUseCase: dia de descanso', () => {
  it('com a semana montada e hoje livre, hoje é descanso: não sugere treino', async () => {
    expect(await consultar({ [outroDia]: 't1' })).toEqual({ sugerido: null, descanso: true });
  });

  it('a semana montada só com fichas do personal também vale', async () => {
    expect(await consultar({}, { conectados: { [outroDia]: { nome: 'Ficha' } } })).toEqual({ sugerido: null, descanso: true });
  });

  it('sem nenhum dia montado, a sugestão por rotação continua', async () => {
    expect(await consultar({})).toEqual({ sugerido: 'rotacao', descanso: false });
  });

  it('semana só com treinos arquivados não é semana montada', async () => {
    const plano = { [outroDia]: 't1', [maisUmDia]: 't2' };
    expect(await consultar(plano, { arquivados: ['t1', 't2'] })).toEqual({ sugerido: 'rotacao', descanso: false });
    expect(await consultar(plano, { arquivados: ['t1'] })).toEqual({ sugerido: null, descanso: true });
  });

  it('dia com treino ou com ficha do personal não é descanso', async () => {
    expect(await consultar({ [hoje]: 't1', [outroDia]: 't2' })).toEqual({ sugerido: 't1', descanso: false });
    expect(await consultar({ [outroDia]: 't2' }, { conectados: { [hoje]: { nome: 'Ficha' } } })).toEqual({ sugerido: null, descanso: false });
  });

  it('sem semana no app, não há dia de descanso', async () => {
    const useCase = new SugerirTreinoUseCase({ dashboardRepository: {} as DashboardRepository });
    expect(await useCase.hojeEhDescanso()).toBe(false);
  });
});
