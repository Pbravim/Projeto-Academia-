import { describe, expect, it } from 'vitest';

import type { ExercicioEvolucao } from '../../../domain/dashboard/repositories/DashboardRepository';

import { buildExerciciosEvolucaoViewModel } from './buildExerciciosEvolucaoViewModel';

const exercicio = (id: string, nome: string, sessoes: [string, [number, number][]][]): ExercicioEvolucao => ({
  exercicioId: id,
  exercicioNome: nome,
  groupMuscle: 'Peito, Triceps',
  sessoes: sessoes.map(([data, series], i) => ({
    sessaoId: `${id}-${i}`,
    dataHoraInicio: data,
    melhorOrm: 0,
    series: series.map(([cargaKg, repeticoes]) => ({ cargaKg, repeticoes })),
  })),
});

describe('buildExerciciosEvolucaoViewModel', () => {
  const supino = exercicio('ex-1', 'Supino Inclinado com Halteres', [
    ['2026-12-28T10:00:00Z', [[25, 6], [25, 6], [25, 5]]],
    ['2026-12-09T10:00:00Z', [[20, 8], [20, 8]]],
  ]);

  it('mostra a série mais pesada da última sessão e quanto a carga subiu contra a anterior', () => {
    const [item] = buildExerciciosEvolucaoViewModel([supino], 'pt-BR');
    expect(item.ultimaSerie).toBe('25 kg × 6');
    expect(item.variacao).toEqual({ direcao: 'subiu', texto: '↑ 5 kg' });
    expect(item.cargas).toEqual([20, 25]);
    expect(item.grupo).toBe('Peito, Tríceps');
  });

  it('com a mesma carga, a variação é em repetições; sem mudança, igual', () => {
    const reps = exercicio('ex-2', 'Rosca', [['2026-12-20T10:00:00Z', [[10, 12]]], ['2026-12-10T10:00:00Z', [[10, 10]]]]);
    const igual = exercicio('ex-3', 'Remada', [['2026-12-20T10:00:00Z', [[40, 8]]], ['2026-12-10T10:00:00Z', [[40, 8]]]]);
    const caiu = exercicio('ex-4', 'Stiff', [['2026-12-20T10:00:00Z', [[37.5, 8]]], ['2026-12-10T10:00:00Z', [[40, 8]]]]);
    const itens = buildExerciciosEvolucaoViewModel([reps, igual, caiu], 'pt-BR');
    expect(itens.find((i) => i.exercicioId === 'ex-2')!.variacao).toEqual({ direcao: 'subiu', texto: '↑ 2 reps' });
    expect(itens.find((i) => i.exercicioId === 'ex-3')!.variacao).toEqual({ direcao: 'igual', texto: 'igual' });
    expect(itens.find((i) => i.exercicioId === 'ex-4')!.variacao).toEqual({ direcao: 'caiu', texto: '↓ 2,5 kg' });
  });

  it('exercício com uma sessão só aparece com a série e sem variação', () => {
    const [item] = buildExerciciosEvolucaoViewModel([exercicio('ex-5', 'Elevacao Lateral', [['2026-12-20T10:00:00Z', [[8, 12]]]])], 'pt-BR');
    expect(item.nomeExibido).toBe('Elevação Lateral');
    expect(item.nome).toBe('Elevacao Lateral');
    expect(item.ultimaSerie).toBe('8 kg × 12');
    expect(item.variacao).toBeNull();
  });

  it('ordena do treinado mais recentemente para o mais antigo e deixa de fora quem não tem série', () => {
    const antigo = exercicio('ex-6', 'Agachamento', [['2026-11-01T10:00:00Z', [[60, 8]]]]);
    const vazio = exercicio('ex-7', 'Prancha', [['2026-12-29T10:00:00Z', []]]);
    expect(buildExerciciosEvolucaoViewModel([antigo, vazio, supino], 'pt-BR').map((i) => i.exercicioId)).toEqual(['ex-1', 'ex-6']);
  });

  it('uma repetição a mais ou a menos fica no singular', () => {
    const [item] = buildExerciciosEvolucaoViewModel([exercicio('ex-8', 'Barra', [['2026-12-28T10:00:00Z', [[25, 6]]], ['2026-12-09T10:00:00Z', [[25, 7]]]])], 'pt-BR');
    expect(item.variacao).toEqual({ direcao: 'caiu', texto: '↓ 1 rep' });
  });

  it('sessão só com 0 kg não vira a última de um exercício que já teve carga', () => {
    const [item] = buildExerciciosEvolucaoViewModel([exercicio('ex-9', 'Leg Press 45', [['2026-12-20T10:00:00Z', [[0, 30]]], ['2026-12-11T10:00:00Z', [[120, 8]]]])], 'pt-BR');
    expect(item.ultimaSerie).toBe('120 kg × 8');
    expect(item.variacao).toBeNull();
    expect(item.cargas).toEqual([120]);
  });

  it('exercício de peso corporal (sempre 0 kg) continua aparecendo', () => {
    const [item] = buildExerciciosEvolucaoViewModel([exercicio('ex-10', 'Flexao', [['2026-12-20T10:00:00Z', [[0, 15]]], ['2026-12-11T10:00:00Z', [[0, 12]]]])], 'pt-BR');
    expect(item.ultimaSerie).toBe('0 kg × 15');
    expect(item.variacao).toEqual({ direcao: 'subiu', texto: '↑ 3 reps' });
  });

  it('a busca acha pelo nome sem acento e pelo grupo', () => {
    const [item] = buildExerciciosEvolucaoViewModel([exercicio('ex-5', 'Elevacao Lateral', [['2026-12-20T10:00:00Z', [[8, 12]]]])], 'pt-BR');
    expect(item.busca).toContain('elevacao lateral');
    expect(item.busca).toContain('triceps');
  });
});
