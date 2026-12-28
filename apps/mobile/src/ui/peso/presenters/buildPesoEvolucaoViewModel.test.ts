import { describe, expect, it } from 'vitest';

import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';

import { buildPesoEvolucaoViewModel } from './buildPesoEvolucaoViewModel';

let seq = 0;
function registro(ano: number, mes: number, dia: number, pesoKg: number, hora = 8): RegistroPesoPrimitives {
  seq += 1;
  return { id: `p${seq}`, pesoKg, dataRegistro: new Date(ano, mes - 1, dia, hora).toISOString(), observacao: null };
}
// 2026-05-08 é sexta.
const hoje = new Date(2026, 4, 8, 15);

describe('buildPesoEvolucaoViewModel', () => {
  it('sem registros: nada vira zero', () => {
    const vm = buildPesoEvolucaoViewModel([], 30, hoje, 'pt-BR');
    expect(vm).toMatchObject({
      chartPoints: [], mediaMovel: [], mediaMovelAtual: null, variacao: null, semDadosNoPeriodo: true,
      mediaSemanal: { valor: null, variacao: null }, mediaMensal: { valor: null, variacao: null },
    });
  });

  it('marca o período escolhido e traduz as opções', () => {
    const vm = buildPesoEvolucaoViewModel([], 90, hoje, 'pt-BR');
    expect(vm.periodos.map((p) => [p.valor, p.label, p.selecionado])).toEqual([
      [7, '7 dias', false], [30, '30 dias', false], [90, '90 dias', true],
      [180, '180 dias', false], [365, '1 ano', false], ['tudo', 'Tudo', false],
    ]);
    expect(buildPesoEvolucaoViewModel([], 'tudo', hoje, 'en-US').periodos[5]).toEqual({ valor: 'tudo', label: 'All', selecionado: true });
  });

  it('um ponto por dia, com a média das pesagens do dia, e a média móvel alinhada', () => {
    const registros = [
      registro(2026, 5, 4, 80), registro(2026, 5, 6, 81, 7), registro(2026, 5, 6, 82, 21), registro(2026, 5, 8, 83),
    ];
    const vm = buildPesoEvolucaoViewModel(registros, 7, hoje, 'pt-BR');
    expect(vm.chartPoints.map((p) => p.pesoKg)).toEqual([80, 81.5, 83]);
    expect(vm.chartPoints).toHaveLength(vm.mediaMovel.length);
    // só o dia 08 tem 3 dias com dado na janela: (80 + 81,5 + 83) / 3
    expect(vm.mediaMovel).toEqual([null, null, 81.5]);
    expect(vm.mediaMovelAtual).toBe('81,5 kg');
    expect(vm.semDadosNoPeriodo).toBe(false);
  });

  it('trocar o período muda os pontos; "tudo" vai até o primeiro registro', () => {
    const registros = [registro(2025, 1, 10, 90), registro(2026, 4, 20, 82), registro(2026, 5, 8, 80)];
    expect(buildPesoEvolucaoViewModel(registros, 7, hoje).chartPoints).toHaveLength(1);
    expect(buildPesoEvolucaoViewModel(registros, 30, hoje).chartPoints).toHaveLength(2);
    expect(buildPesoEvolucaoViewModel(registros, 'tudo', hoje).chartPoints).toHaveLength(3);
  });

  it('variação em kg e %, com sinal, no formato do idioma', () => {
    const registros = [registro(2026, 4, 20, 80), registro(2026, 5, 8, 78)];
    expect(buildPesoEvolucaoViewModel(registros, 30, hoje, 'pt-BR').variacao)
      .toEqual({ kg: '-2,0 kg', percentual: '-2,5%', aumentou: false });
    expect(buildPesoEvolucaoViewModel([registro(2026, 4, 20, 80), registro(2026, 5, 8, 82)], 30, hoje, 'en-US').variacao)
      .toEqual({ kg: '+2.0 kg', percentual: '+2.5%', aumentou: true });
  });

  it('variação nula não ganha sinal de queda; um só dia no período não tem variação', () => {
    const iguais = [registro(2026, 5, 1, 80), registro(2026, 5, 8, 80)];
    expect(buildPesoEvolucaoViewModel(iguais, 30, hoje).variacao).toEqual({ kg: '0,0 kg', percentual: '0,0%', aumentou: false });
    expect(buildPesoEvolucaoViewModel([registro(2026, 5, 8, 80)], 30, hoje).variacao).toBeNull();
  });

  it('médias da semana e do mês com a variação contra o período anterior', () => {
    const registros = [
      registro(2026, 4, 10, 84), registro(2026, 4, 28, 82), registro(2026, 5, 4, 80), registro(2026, 5, 8, 81),
    ];
    const vm = buildPesoEvolucaoViewModel(registros, 30, hoje, 'pt-BR');
    expect(vm.mediaSemanal).toEqual({ valor: '80,5 kg', variacao: '-1,5 kg vs. anterior' });
    expect(vm.mediaMensal).toEqual({ valor: '80,5 kg', variacao: '-2,5 kg vs. anterior' });
  });

  it('sem período anterior, mostra a média sem variação', () => {
    const vm = buildPesoEvolucaoViewModel([registro(2026, 5, 5, 80)], 30, hoje, 'pt-BR');
    expect(vm.mediaSemanal).toEqual({ valor: '80,0 kg', variacao: null });
  });
});
