import { describe, expect, it } from 'vitest';

import type { ExecucaoExercicio, ExecucaoExercicioSerie } from '../../../domain/historico/repositories/HistoricoRepository';
import type { SerieParaPR } from '../../../domain/progressao/personalRecords';

import { buildUltimaSessaoViewModel } from './buildUltimaSessaoViewModel';

const feita = (id: string, ordem: number, cargaKg: number, repeticoes: number): ExecucaoExercicioSerie =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie: 'valida', observacao: null });
const sessao = (id: string, data: string, series: ExecucaoExercicioSerie[]): ExecucaoExercicio =>
  ({ sessaoTreinoId: id, dataExecucao: data, nomeSnapshot: 'Supino', series });
const hoje = (id: string, ordem: number, cargaKg: number | null, repeticoes: number | null, tipoSerie = 'valida'): SerieParaPR =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie });

const historico = [
  sessao('s2', '2026-12-24T12:00:00Z', [feita('a', 1, 60, 8), feita('b', 2, 60, 7), feita('c', 3, 57.5, 8)]),
  sessao('s1', '2026-12-17T12:00:00Z', [feita('d', 1, 57.5, 8), feita('e', 2, 57.5, 8)]),
];

describe('buildUltimaSessaoViewModel', () => {
  it('sem histórico não há cartão', () => {
    expect(buildUltimaSessaoViewModel([], [], 'pt-BR')).toBeNull();
  });

  it('antes da primeira série mostra a última sessão e marca a 1ª como a próxima a superar', () => {
    const vm = buildUltimaSessaoViewModel([], historico, 'pt-BR')!;

    expect(vm.data).toBe('24/12');
    expect(vm.series).toEqual([
      { ordem: 1, texto: '60 kg × 8', estado: 'proxima' },
      { ordem: 2, texto: '60 kg × 7', estado: 'pendente' },
      { ordem: 3, texto: '57,5 kg × 8', estado: 'pendente' },
    ]);
    expect(vm.comparacoes.size).toBe(0);
  });

  it('lista as sessões antes da última, resumidas em uma linha', () => {
    const vm = buildUltimaSessaoViewModel([], historico, 'pt-BR')!;

    expect(vm.anteriores).toEqual([{ data: '17/12', resumo: '57,5 kg × 8 · 57,5 kg × 8' }]);
  });

  it('compara cada série de hoje com a da mesma posição e avança a próxima', () => {
    const vm = buildUltimaSessaoViewModel([hoje('h1', 1, 62.5, 8), hoje('h2', 2, 60, 7)], historico, 'pt-BR')!;

    expect(vm.series.map((s) => s.estado)).toEqual(['feita', 'feita', 'proxima']);
    expect(vm.comparacoes.get('h1')).toEqual({ tendencia: 'acima', texto: '↑ última vez: 60 kg × 8' });
    expect(vm.comparacoes.get('h2')).toEqual({ tendencia: 'igual', texto: '→ igual à última vez' });
  });

  it('série abaixo da última vez mostra o que foi feito antes', () => {
    const vm = buildUltimaSessaoViewModel([hoje('h1', 1, 60, 6)], historico, 'pt-BR')!;

    expect(vm.comparacoes.get('h1')).toEqual({ tendencia: 'abaixo', texto: '↓ última vez: 60 kg × 8' });
  });

  it('aquecimento de hoje não ocupa posição na comparação', () => {
    const vm = buildUltimaSessaoViewModel(
      [hoje('w', 1, 20, 15, 'aquecimento'), hoje('h1', 2, 60, 9)], historico, 'pt-BR',
    )!;

    expect(vm.comparacoes.has('w')).toBe(false);
    expect(vm.comparacoes.get('h1')?.tendencia).toBe('acima');
    expect(vm.series.map((s) => s.estado)).toEqual(['feita', 'proxima', 'pendente']);
  });

  it('série a mais que na última sessão fica sem comparação', () => {
    const series = [1, 2, 3, 4].map((n) => hoje(`h${n}`, n, 60, 8));
    const vm = buildUltimaSessaoViewModel(series, historico, 'pt-BR')!;

    expect(vm.comparacoes.has('h4')).toBe(false);
    expect(vm.series.every((s) => s.estado === 'feita')).toBe(true);
  });

  it('usa o formato de número e o texto do idioma', () => {
    const vm = buildUltimaSessaoViewModel([hoje('h1', 1, 60, 6)], historico, 'en-US')!;

    expect(vm.series[2].texto).toBe('57.5 kg × 8');
    expect(vm.comparacoes.get('h1')?.texto).toBe('↓ last time: 60 kg × 8');
  });
});
