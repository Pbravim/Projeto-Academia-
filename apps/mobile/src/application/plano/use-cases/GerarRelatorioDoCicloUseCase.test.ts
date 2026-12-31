import { describe, expect, it, vi } from 'vitest';

import { MedidaCorporal } from '../../../domain/medidas/medidas';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import type { Plano } from '../../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';

import { type GerarRelatorioDoCicloDependencies,GerarRelatorioDoCicloUseCase } from './GerarRelatorioDoCicloUseCase';

const SEMANA: PlanoSemanal = { seg: 't1', ter: null, qua: 't1', qui: null, sex: null, sab: null, dom: null };
const PLANO: Plano = {
  id: 'p', nome: 'Ciclo', dataInicio: '2026-11-02', blocoAplicadoId: 'a',
  blocos: [{ id: 'a', nome: 'Base', ordem: 0, objetivo: 'hipertrofia', semanas: 2, regra: 'dupla' }],
};
const em = (dia: number, hora = 18) => new Date(2026, 10, dia, hora);

function montar(parte: Partial<GerarRelatorioDoCicloDependencies> = {}) {
  const deps: GerarRelatorioDoCicloDependencies = {
    planoRepository: { getAtivo: vi.fn(async () => PLANO), getSemanaDoBloco: vi.fn(async () => SEMANA) },
    dashboardRepository: {
      getEvolucaoExercicios: vi.fn(async () => [{
        exercicioId: 'supino', exercicioNome: 'Supino', groupMuscle: 'peito',
        sessoes: [{ sessaoId: 's1', dataHoraInicio: em(2).toISOString(), melhorOrm: 0, series: [{ cargaKg: 50, repeticoes: 8 }] }],
      }]),
    },
    registroPesoRepository: {
      list: async () => [RegistroPeso.create({ id: 'p1', pesoKg: 82, dataRegistro: em(2, 8) }), RegistroPeso.create({ id: 'p2', pesoKg: 80, dataRegistro: em(14, 8) })],
    },
    medidaRepository: {
      list: async () => [MedidaCorporal.create({ id: 'm1', dataRegistro: em(3, 8), valores: { 'circ.cintura': 90 }, agora: em(20) })],
    },
    perfil: { ler: async () => null },
    fotos: { listar: async () => [{ data: '2026-11-02', pose: 'frente', uri: 'a' }, { data: '2026-11-15', pose: 'frente', uri: 'b' }] },
    now: () => em(20),
    ...parte,
  };
  return { deps, useCase: new GerarRelatorioDoCicloUseCase(deps) };
}

describe('GerarRelatorioDoCicloUseCase', () => {
  it('junta plano, treinos, peso, medidas e fotos no relatório', async () => {
    const { deps, useCase } = montar();
    const r = await useCase.execute();

    expect(r).toMatchObject({ nome: 'Ciclo', estado: 'encerrado', fim: '2026-11-15', totalSeries: 1 });
    expect(r!.aderencia).toEqual({ feitos: 1, previstos: 4, percentual: 25 });
    expect(r!.medidas.map((m) => m.chave)).toEqual(['peso', 'circ.cintura']);
    expect(r!.medidas[0]).toMatchObject({ inicial: { valor: 82 }, final: { valor: 80 } });
    expect(r!.fotos).toHaveLength(1);
    // Todas as sessões, de qualquer treino e as livres.
    expect(deps.dashboardRepository.getEvolucaoExercicios).toHaveBeenCalledWith(null);
    expect(deps.planoRepository.getSemanaDoBloco).toHaveBeenCalledWith('a');
  });

  it('sem plano, ou com plano sem data de início, não há relatório nem leitura à toa', async () => {
    const semPlano = montar({ planoRepository: { getAtivo: async () => null, getSemanaDoBloco: vi.fn() } });
    await expect(semPlano.useCase.execute()).resolves.toBeNull();

    const semData = montar({ planoRepository: { getAtivo: async () => ({ ...PLANO, dataInicio: null }), getSemanaDoBloco: vi.fn() } });
    await expect(semData.useCase.execute()).resolves.toBeNull();
    expect(semData.deps.planoRepository.getSemanaDoBloco).not.toHaveBeenCalled();
    expect(semData.deps.dashboardRepository.getEvolucaoExercicios).not.toHaveBeenCalled();
  });

  it('falha ao ler peso, medidas, perfil ou fotos não derruba o relatório de treino', async () => {
    const falha = async () => { throw new Error('indisponível'); };
    const { useCase } = montar({
      registroPesoRepository: { list: falha }, medidaRepository: { list: falha }, perfil: { ler: falha }, fotos: { listar: falha },
    });
    const r = await useCase.execute();
    expect(r!.totalSeries).toBe(1);
    expect([r!.medidas, r!.fotos]).toEqual([[], []]);
  });

  it('falha ao ler os treinos sobe para a tela avisar', async () => {
    const { useCase } = montar({ dashboardRepository: { getEvolucaoExercicios: async () => { throw new Error('banco fechado'); } } });
    await expect(useCase.execute()).rejects.toThrow('banco fechado');
  });
});
