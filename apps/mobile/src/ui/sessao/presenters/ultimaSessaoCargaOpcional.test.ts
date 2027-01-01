import { describe, expect, it } from 'vitest';

import { sessaoVeioDaFicha } from '../../../application/prescricoes/sessaoPrescritaNaSessaoNormal';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { cargasOpcionaisQueFaltam, proximaCargaOpcional } from '../../../domain/progressao/sessoesAnteriores';
import { cargaParaCampo, lerCargaOpcional } from '../valoresDoFormulario';

import { buildUltimaSessaoCargaOpcionalViewModel } from './buildUltimaSessaoViewModel';

/** #292: última sessão de exercício de carga opcional, com e sem carga. */

const comCarga = (id: string, ordem: number, cargaKg: number, repeticoes = 12, tipoSerie: 'valida' | 'aquecimento' = 'valida') =>
  ({ id, ordem, cargaKg, repeticoes, tipoSerie, observacao: null });
const semCarga = (id: string, ordem: number, over: Record<string, unknown> = {}) =>
  ({ id, ordem, cargaKg: null, repeticoes: 15, duracaoSegundos: null, tipoSerie: 'valida' as const, observacao: null, ...over });
const sessao = (id: string, dia: number, series: ExecucaoExercicio['series'], seriesSoExibicao?: ExecucaoExercicio['seriesSoExibicao']): ExecucaoExercicio =>
  ({ sessaoTreinoId: id, dataExecucao: `2026-12-${dia}T12:00:00Z`, nomeSnapshot: 'Punho', series, seriesSoExibicao });

const MISTA = sessao('s2', 24, [comCarga('b', 2, 2.5)], [semCarga('a', 1)]);
const ANTIGA = sessao('s1', 17, [comCarga('c', 1, 3)]);

describe('carga proposta para a próxima série', () => {
  it('sem sessão anterior: a carga padrão do treino e, depois da primeira série, a de hoje', () => {
    expect(proximaCargaOpcional([], [], null)).toBeNull();
    expect(proximaCargaOpcional([], [], 3)).toBe(3);
    expect(proximaCargaOpcional([null], [], 3)).toBeNull();
    expect(proximaCargaOpcional([4], [], 3)).toBe(4);
  });

  it('segue a série de mesma posição e, passando do fim, a última, à frente da carga padrão', () => {
    expect([[], [null], [null, 2.5], [null, 2.5, 2.5]].map((hoje) => proximaCargaOpcional(hoje, [MISTA, ANTIGA], 9)))
      .toEqual([null, 2.5, 2.5, 2.5]);
  });

  it.each([[1], [4], [null]])('hoje fugiu da última sessão (%s em vez de 3): mantém a escolha de hoje', (feita) => {
    const ultima = sessao('s1', 17, [comCarga('a', 1, 3), comCarga('b', 2, 5)]);

    expect(proximaCargaOpcional([feita], [ultima], 9)).toBe(feita);
  });

  it.each<[string, (number | null)[], (number | null)[], number | null]>([
    ['tirou a carga na primeira e a segunda coincide', [2.5, null, 5], [null, null], null],
    ['baixou na primeira e a segunda coincide', [5, 3, 5], [3, 3], 3],
  ])('%s: a escolha de hoje continua na terceira', (_caso, antes, hoje, esperada) => {
    const ultima = sessao('s1', 17,
      antes.flatMap((kg, i) => (kg === null ? [] : [comCarga(`c${i}`, i + 1, kg)])),
      antes.flatMap((kg, i) => (kg === null ? [semCarga(`c${i}`, i + 1)] : [])));

    expect(proximaCargaOpcional(hoje, [ultima], 9)).toBe(esperada);
    expect(cargasOpcionaisQueFaltam(3, hoje[0], [], [ultima])).toEqual([esperada, esperada, esperada]);
  });

  it('a última sessão sem carga não cede a vez a uma mais antiga com carga', () => {
    expect(proximaCargaOpcional([], [ANTIGA, sessao('s3', 28, [], [semCarga('d', 1)])], 9)).toBeNull();
  });

  it('as séries que faltam partem da carga do campo e seguem a mesma regra', () => {
    expect(cargasOpcionaisQueFaltam(3, null, [], [MISTA])).toEqual([null, 2.5, 2.5]);
    expect(cargasOpcionaisQueFaltam(2, 4, [null], [MISTA])).toEqual([4, 4]);
    expect(cargasOpcionaisQueFaltam(0, 4, [], [MISTA])).toEqual([]);
  });

  it('aquecimento sem carga não conta como a última vez', () => {
    const soAquecimento = sessao('s3', 28, [], [semCarga('w', 1, { tipoSerie: 'aquecimento' })]);
    const comAquecimento = sessao('s2', 24, [comCarga('b', 2, 2.5)], [semCarga('w', 1, { tipoSerie: 'aquecimento' })]);

    expect(proximaCargaOpcional([], [soAquecimento, ANTIGA], null)).toBe(3);
    expect(proximaCargaOpcional([], [comAquecimento], null)).toBe(2.5);
  });
});

describe('cartão da última sessão com carga opcional', () => {
  it('mostra a carga quando houve e "sem carga" quando não, sem nenhuma série a superar', () => {
    const vm = buildUltimaSessaoCargaOpcionalViewModel([], [MISTA, ANTIGA], 'pt-BR')!;

    expect(vm.data).toBe('24/12');
    expect(vm.series).toEqual([
      { ordem: 1, texto: '15 reps · sem carga', estado: 'pendente' },
      { ordem: 2, texto: '2,5 kg × 12', estado: 'pendente' },
    ]);
    expect(vm.anteriores).toEqual([{ data: '17/12', resumo: '3 kg × 12' }]);
    expect(vm.comparacoes.size).toBe(0);
  });

  it('marca como feita a posição já registrada hoje, sem contar o aquecimento', () => {
    const vm = buildUltimaSessaoCargaOpcionalViewModel([{ tipoSerie: 'aquecimento' }, { tipoSerie: 'valida' }], [MISTA], 'pt-BR')!;

    expect(vm.series.map((s) => s.estado)).toEqual(['feita', 'pendente']);
  });

  it('sustentação mostra a duração, no idioma do app', () => {
    const hold = sessao('s1', 17, [], [
      semCarga('a', 1, { repeticoes: null, duracaoSegundos: 30, cargaKg: 8.5 }),
      semCarga('b', 2, { repeticoes: null, duracaoSegundos: 30 }),
    ]);

    expect(buildUltimaSessaoCargaOpcionalViewModel([], [hold], 'en-US')!.series.map((s) => s.texto)).toEqual(['30s · 8.5 kg', '30s · no load']);
  });

  it('sem histórico não há cartão', () => {
    expect(buildUltimaSessaoCargaOpcionalViewModel([], [], 'pt-BR')).toBeNull();
  });
});

describe('texto do campo de carga', () => {
  it.each([[2.5, '2,5', '2.5'], [1000, '1000', '1000'], [1.0625, '1,0625', '1.0625'], [null, '', '']])('%s', (kg, pt, en) => {
    expect(cargaParaCampo(kg, 'pt-BR')).toBe(pt);
    expect(cargaParaCampo(kg, 'en-US')).toBe(en);
    expect(lerCargaOpcional(pt)).toBe(kg ?? undefined);
  });

  it('zero é sem carga; negativo e texto não valem', () => {
    expect(lerCargaOpcional('0')).toBeUndefined();
    expect(lerCargaOpcional('-1')).toBeNaN();
    expect(lerCargaOpcional(',')).toBeNaN();
  });
});

describe('sessão que veio de ficha do personal', () => {
  const linha = (id: string) => ({ id, sessaoTreinoId: 's1' });

  it('é reconhecida pelas linhas da ficha, mesmo com exercício acrescentado depois', () => {
    expect(sessaoVeioDaFicha([linha('avulso'), linha('s1:seed-ex-284')])).toBe(true);
    expect(sessaoVeioDaFicha([linha('avulso'), linha('s10:seed-ex-284')])).toBe(false);
    expect(sessaoVeioDaFicha([])).toBe(false);
  });
});
