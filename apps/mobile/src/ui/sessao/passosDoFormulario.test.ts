import { describe, expect, it } from 'vitest';

import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';

import {
  aoChegarCargaDoHistorico, aoChegarRepsDoHistorico, aoMudarSeries, comErroDeCarga, iniciar, mudar, usar, valoresDigitados,
} from './estadoDoFormulario';
import { validarSerie } from './formularioDaSerie';
import { aplicarPasso, paraPassos, paraSeletor } from './passosDoFormulario';

/** #315, pré-requisitos da fatia 7: o estado no modo "passos" (− e +). */

const exercicio = (over: Record<string, unknown> = {}) => ({
  id: 'se1', exercicioId: 'ex1', trackingTypeSnapshot: 'reps_load', cargaPadrao: null, execucoesRecomendadas: null,
  duracaoRecomendadaSegundos: null, intensidadeRecomendada: null, distanciaRecomendadaMetros: null, ...over,
}) as unknown as SessaoExercicioPrimitives;

const serie = (over: Record<string, unknown> = {}) => ({
  id: 'a', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 60, repeticoes: 8, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
}) as unknown as SerieComSegmentos;

const FORCA = { locale: 'pt-BR', cargaOpcional: false } as const;
const OPCIONAL = { locale: 'pt-BR', cargaOpcional: true } as const;

const seletor = (over: Record<string, unknown> = {}, series: SerieComSegmentos[] = []) =>
  iniciar(exercicio(over), series, [], 'pt-BR');
const abrir = (over: Record<string, unknown> = {}, series: SerieComSegmentos[] = []) =>
  paraPassos(seletor(over, series), FORCA);
const opcional = (cargaPadrao: number | null = null) =>
  paraPassos(seletor({ exercicioId: 'seed-ex-285', trackingTypeSnapshot: 'reps_only', cargaPadrao }), OPCIONAL);

describe('paraPassos', () => {
  it('sem prescrição nem histórico: carga "0" e as repetições do seletor, gravando 0 kg', () => {
    const estado = abrir();
    expect(estado).toMatchObject({
      cargaModo: 'text', cargaTexto: '0', repsModo: 'text', repsTexto: '8',
      cargaMexida: false, repsMexidas: false, pediuDigitar: false, cargaDigitada: null,
    });
    expect(validarSerie('reps_load', false, valoresDigitados(estado, 'reps_load', false)))
      .toEqual({ ok: true, valores: { cargaKg: 0, repeticoes: 8 } });
  });

  it.each([
    ['prescrita', { cargaPadrao: 42.5, execucoesRecomendadas: 10 }, [], '42,5', '10'],
    ['fora do seletor', { cargaPadrao: 41.3 }, [], '41,3', '8'],
    ['da última série', {}, [serie({ cargaKg: 41.3, repeticoes: 35 })], '41,3', '35'],
    // O seletor vai até 30: era o que ele mostraria e gravaria.
    ['reps prescritas acima do seletor', { execucoesRecomendadas: 40 }, [], '0', '30'],
  ])('carga %s', (_caso, over, series, carga, reps) => {
    expect(abrir(over, series as SerieComSegmentos[])).toMatchObject({ cargaTexto: carga, repsTexto: reps });
  });

  it('é idempotente: não refaz o que a pessoa apagou', () => {
    const estado = abrir();
    expect(paraPassos(estado, FORCA)).toBe(estado);
    expect(paraPassos(mudar(estado, 'carga', ''), FORCA).cargaTexto).toBe('');
  });

  it('é serializável', () => {
    const estado = abrir();
    expect(JSON.parse(JSON.stringify(estado))).toEqual(estado);
  });

  it('carga opcional vazia continua "sem carga"', () => {
    expect(opcional().cargaTexto).toBe('');
    expect(opcional(2.5).cargaTexto).toBe('2,5');
  });

  it('não sobe o teclado depois de um "Usar" no modo seletor', () => {
    const digitado = usar(seletor({ cargaPadrao: 40 }), { origem: 'progressao', cargaKg: 42.5 });
    expect(paraPassos(digitado, FORCA)).toMatchObject({ cargaTexto: '42,5', pediuDigitar: false, cargaMexida: true });
  });
});

describe('aplicarPasso', () => {
  it.each([
    ['19', 1, '20'], ['20', 1, '22,5'], ['20', -1, '19'], ['22,5', -1, '20'], ['', 1, '1'], ['abc', -1, '0'],
    ['0', -1, '0'], ['9998', 1, '9999'], ['9999', 1, '9999'], ['41,3', 1, '43,8'],
  ] as const)('carga "%s" com %i vira "%s"', (de, direcao, para) => {
    expect(aplicarPasso(mudar(abrir(), 'carga', de), 'carga', direcao).cargaTexto).toBe(para);
  });

  it('em en-US usa ponto', () => {
    const estado = paraPassos(seletor({ cargaPadrao: 20 }), { locale: 'en-US', cargaOpcional: false });
    expect(aplicarPasso(estado, 'carga', 1).cargaTexto).toBe('22.5');
  });

  it('marca a carga como mexida e limpa o erro', () => {
    const estado = aplicarPasso(comErroDeCarga(abrir(), 'ruim'), 'carga', 1);
    expect(estado).toMatchObject({ cargaMexida: true, repsMexidas: false, cargaErro: null, cargaDigitada: { enviadaCom: null } });
  });

  it.each([['8', 1, '9'], ['1', -1, '1'], ['', 1, '1'], ['', -1, '1']] as const)('reps "%s" com %i vira "%s"', (de, direcao, para) => {
    const estado = aplicarPasso(mudar(abrir(), 'reps', de), 'reps', direcao);
    expect(estado).toMatchObject({ repsTexto: para, repsMexidas: true, cargaMexida: false });
  });

  it('repsSo altera o campo de só repetições, e o erro de carga fica', () => {
    const estado = aplicarPasso(comErroDeCarga(abrir({ execucoesRecomendadas: 10 }), 'ruim'), 'repsSo', 1);
    expect(estado).toMatchObject({ repsSoTexto: '11', repsTexto: '10', cargaErro: 'ruim' });
  });

  it.each([
    ['', 1, '1'], ['', -1, ''], ['0', -1, ''], ['1', -1, ''], ['2', -1, '1'],
  ] as const)('carga opcional "%s" com %i vira "%s"', (de, direcao, para) => {
    const estado = aplicarPasso(mudar(opcional(), 'carga', de), 'carga', direcao);
    expect(estado).toMatchObject({ cargaTexto: para, cargaMexida: true });
  });

  it('a proposta de carga não apaga o que o − deixou sem carga', () => {
    const semCarga = aplicarPasso(opcional(5), 'carga', -1);
    expect(aoMudarSeries(aplicarPasso(mudar(semCarga, 'carga', ''), 'carga', -1), 5, 0, 'pt-BR').cargaTexto).toBe('');
  });

  it('fora do modo "passos" não muda nada', () => {
    const estado = seletor();
    expect(aplicarPasso(estado, 'carga', 1)).toBe(estado);
  });
});

describe('histórico que chega depois, no modo "passos"', () => {
  it('preenche o texto do que não foi mexido, com o valor exato', () => {
    const estado = aoChegarRepsDoHistorico(aoChegarCargaDoHistorico(abrir(), 41.3), 35);
    expect(estado).toMatchObject({ cargaTexto: '41,3', repsTexto: '35', cargaModo: 'text', repsModo: 'text' });
    expect(valoresDigitados(estado, 'reps_load', false)).toMatchObject({ carga: '41,3', repeticoes: '35' });
  });

  it('respeita o mexido', () => {
    const mexido = aplicarPasso(aplicarPasso(abrir(), 'carga', 1), 'reps', 1);
    expect(aoChegarCargaDoHistorico(mexido, 50)).toBe(mexido);
    expect(aoChegarRepsDoHistorico(mexido, 5)).toBe(mexido);
  });

  it('sem valor ou com repetições que não valem, não muda', () => {
    const estado = abrir();
    expect(aoChegarCargaDoHistorico(estado, null)).toBe(estado);
    expect(aoChegarRepsDoHistorico(estado, 0)).toBe(estado);
  });
});

describe('paraSeletor', () => {
  it('volta ao seletor com o valor que estava no campo', () => {
    const volta = paraSeletor(aplicarPasso(abrir({ cargaPadrao: 20, execucoesRecomendadas: 10 }), 'carga', 1));
    expect(volta).toMatchObject({ cargaModo: 'carousel', repsModo: 'carousel', repsIndice: 9 });
    expect(valoresDigitados(volta, 'reps_load', false).carga).toBe(22.5);
    expect(aplicarPasso(volta, 'carga', 1)).toBe(volta);
  });

  it('o que o seletor não tem continua digitado', () => {
    const volta = paraSeletor(abrir({}, [serie({ cargaKg: 41.3, repeticoes: 35 })]));
    expect(volta).toMatchObject({ cargaModo: 'text', cargaTexto: '41,3', repsModo: 'text', repsTexto: '35' });
  });

  it('no modo seletor devolve o mesmo objeto', () => {
    const estado = seletor();
    expect(paraSeletor(estado)).toBe(estado);
  });
});
