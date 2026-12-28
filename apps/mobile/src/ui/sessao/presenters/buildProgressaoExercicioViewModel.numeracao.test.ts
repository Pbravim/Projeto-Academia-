import { describe, expect, it } from 'vitest';

import { progressaoExecucao, progressaoSerie } from '../../../test/progressaoFixtures';

import { buildProgressaoExercicioViewModel } from './buildProgressaoExercicioViewModel';

// #156: apagar uma série deixa um buraco na `ordem` gravada (MAX+1 no registro), mas a lista
// "Séries registradas" numera pela posição. O cartão de PR tem de mostrar o mesmo número.
describe('numeração da série no cartão de PR (#156)', () => {
  it('numera pela posição na lista quando a ordem gravada tem buraco', () => {
    const vm = buildProgressaoExercicioViewModel([progressaoSerie({ ordem: 2 })], [progressaoExecucao()], 'pt-BR');
    expect(vm.prs.length).toBeGreaterThan(0);
    for (const pr of vm.prs) expect(pr.label).toMatch(/^Série 1 · /);
  });

  it('conta as séries sem PR e as não válidas na posição, como a lista faz', () => {
    const series = [
      progressaoSerie({ id: 'aquecimento', ordem: 2, tipoSerie: 'aquecimento', cargaKg: 20 }),
      progressaoSerie({ id: 'recorde', ordem: 5 }),
    ];
    const vm = buildProgressaoExercicioViewModel(series, [progressaoExecucao()], 'pt-BR');
    expect(vm.prs.length).toBeGreaterThan(0);
    for (const pr of vm.prs) {
      expect(pr.serieId).toBe('recorde');
      expect(pr.label).toMatch(/^Série 2 · /);
    }
  });

  it('usa a ordem gravada só para ordenar, não a ordem do array recebido', () => {
    const series = [progressaoSerie({ id: 'b', ordem: 7, cargaKg: 70 }), progressaoSerie({ id: 'a', ordem: 3 })];
    const vm = buildProgressaoExercicioViewModel(series, [progressaoExecucao()], 'pt-BR');
    const porSerie = new Map(vm.prs.map((pr) => [pr.serieId, pr.label.split(' · ')[0]]));
    expect(porSerie.get('a')).toBe('Série 1');
    expect(porSerie.get('b')).toBe('Série 2');
  });
});
