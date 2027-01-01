import { describe, expect, it, vi } from 'vitest';

import { Exercise, VERSAO_PROVISORIA } from '../../domain/exercises/entities/Exercise';

import { gruposMuscularesDoCatalogo } from './gruposMuscularesDoCatalogo';
import { idLocalDoExercicioPrescrito } from './sessaoPrescritaNaSessaoNormal';

const exercicio = (id: string, groupMuscles: string[], catalogVersion?: number) =>
  Exercise.create({ id, name: id, groupMuscles, catalogVersion, createdAt: new Date(0) });

describe('grupos musculares da ficha recebida', () => {
  it('usa o catálogo e o exercício local do personal, sem provisório nem o grupo genérico', async () => {
    const proprio = idLocalDoExercicioPrescrito('aluno', 'do-personal');
    const findByIds = vi.fn(async () => [
      exercicio('supino', ['Peito', 'Triceps']), exercicio('provisorio', ['Peito'], VERSAO_PROVISORIA), exercicio(proprio, ['Outros']),
    ]);
    const grupos = await gruposMuscularesDoCatalogo({ findByIds })('aluno', [
      { id: 'supino', nome: 'Supino', tipo: 'reps_load' }, { id: 'provisorio', nome: 'P', tipo: 'reps_load' },
      { id: 'do-personal', nome: 'D', tipo: 'reps_load', proprio: true }, { id: 'ausente', nome: 'A', tipo: 'reps_load' },
    ]);
    expect(findByIds).toHaveBeenCalledWith(['supino', 'provisorio', proprio, 'ausente']);
    expect(Object.fromEntries(grupos)).toEqual({ supino: ['Peito', 'Triceps'], provisorio: [], 'do-personal': [], ausente: [] });
  });

  it('não consulta o banco sem exercícios', async () => {
    const findByIds = vi.fn(async () => []);
    expect((await gruposMuscularesDoCatalogo({ findByIds })('aluno', [])).size).toBe(0);
    expect(findByIds).not.toHaveBeenCalled();
  });
});
