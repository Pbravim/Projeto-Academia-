import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';
import { formatNumber } from '../shared/i18n/formatters';

import {
  type ContextoDoConcluir,
  seriesQueFaltam,
  seriesQueSeraoGravadas,
  textoDoQueSeraGravado,
  type TipoDeRegistro,
  validarSerie,
  type ValoresDigitados,
} from './formularioDaSerie';

const digitados = (parcial: Partial<ValoresDigitados> = {}): ValoresDigitados => ({
  carga: '', repeticoes: '', minutos: '', segundos: '', intensidade: '', distancia: '', ...parcial,
});

const erro = (campo: string, chave: string) => ({ ok: false, erro: { campo, chave: `sessao.detalhe.${chave}` } });
const cargaInvalida = erro('carga', 'cargaInvalida');
const repsInvalidas = erro('repeticoes', 'repsInvalidas');

type Caso = [string, Partial<ValoresDigitados>, unknown];

const verificar = (tipo: TipoDeRegistro, cargaOpcional: boolean, parcial: Partial<ValoresDigitados>, esperado: unknown) => {
  const resultado = validarSerie(tipo, cargaOpcional, digitados(parcial));
  expect(resultado).toStrictEqual(esperado);
};
const valido = (valores: object) => ({ ok: true, valores });

describe('validarSerie: reps_load', () => {
  const casos: Caso[] = [
    ['seletor (números)', { carga: 42.5, repeticoes: 10 }, valido({ cargaKg: 42.5, repeticoes: 10 })],
    ['texto', { carga: '20', repeticoes: '8' }, valido({ cargaKg: 20, repeticoes: 8 })],
    ['vírgula decimal', { carga: '22,5', repeticoes: '8' }, valido({ cargaKg: 22.5, repeticoes: 8 })],
    ['ponto decimal', { carga: '22.5', repeticoes: '8' }, valido({ cargaKg: 22.5, repeticoes: 8 })],
    ['carga zero', { carga: '0', repeticoes: '1' }, valido({ cargaKg: 0, repeticoes: 1 })],
    ['acima do seletor', { carga: '500', repeticoes: '100' }, valido({ cargaKg: 500, repeticoes: 100 })],
    ['repetições quebradas truncam', { carga: '10', repeticoes: '2,7' }, valido({ cargaKg: 10, repeticoes: 2 })],
    ['carga vazia', { carga: '', repeticoes: '8' }, cargaInvalida],
    ['carga negativa', { carga: '-1', repeticoes: '8' }, cargaInvalida],
    ['carga não numérica', { carga: 'abc', repeticoes: '8' }, cargaInvalida],
    ['repetições vazias', { carga: '10', repeticoes: '' }, repsInvalidas],
    ['repetições zero', { carga: '10', repeticoes: '0' }, repsInvalidas],
    ['repetições negativas', { carga: '10', repeticoes: '-3' }, repsInvalidas],
    ['repetições não numéricas', { carga: '10', repeticoes: 'x' }, repsInvalidas],
    ['os dois inválidos: a carga vem primeiro', {}, cargaInvalida],
  ];
  it.each(casos)('%s', (_nome, parcial, esperado) => verificar('reps_load', false, parcial, esperado));
});

describe('validarSerie: reps_only', () => {
  const semCarga: Caso[] = [
    ['válido, carga do campo ignorada', { repeticoes: '12', carga: 'abc' }, valido({ repeticoes: 12, cargaKg: undefined })],
    ['vazio', {}, repsInvalidas],
    ['zero', { repeticoes: '0' }, repsInvalidas],
    ['não numérico', { repeticoes: 'x' }, repsInvalidas],
  ];
  it.each(semCarga)('sem carga opcional: %s', (_nome, parcial, esperado) => verificar('reps_only', false, parcial, esperado));

  const comCarga: Caso[] = [
    ['carga vazia = sem carga', { repeticoes: '12' }, valido({ repeticoes: 12, cargaKg: undefined })],
    ['só espaços = sem carga', { repeticoes: '12', carga: '  ' }, valido({ repeticoes: 12, cargaKg: undefined })],
    ['zero = sem carga', { repeticoes: '12', carga: '0' }, valido({ repeticoes: 12, cargaKg: undefined })],
    ['vírgula decimal', { repeticoes: '12', carga: '2,5' }, valido({ repeticoes: 12, cargaKg: 2.5 })],
    ['carga negativa', { repeticoes: '12', carga: '-2' }, cargaInvalida],
    ['carga não numérica', { repeticoes: '12', carga: 'abc' }, cargaInvalida],
    ['os dois inválidos: as repetições vêm primeiro', { carga: 'abc' }, repsInvalidas],
  ];
  it.each(comCarga)('com carga opcional: %s', (_nome, parcial, esperado) => verificar('reps_only', true, parcial, esperado));
});

describe('validarSerie: hold', () => {
  const duracaoInvalida = erro('duracao', 'duracaoInvalidaHold');
  const casos: [string, boolean, Partial<ValoresDigitados>, unknown][] = [
    ['válido', false, { segundos: '30' }, valido({ duracaoSegundos: 30, cargaKg: undefined })],
    ['um segundo', false, { segundos: '1' }, valido({ duracaoSegundos: 1, cargaKg: undefined })],
    ['minutos não contam', false, { minutos: '2', segundos: '' }, duracaoInvalida],
    ['vazio', false, {}, duracaoInvalida],
    ['zero', false, { segundos: '0' }, duracaoInvalida],
    ['não numérico', false, { segundos: 'x' }, duracaoInvalida],
    ['carga opcional', true, { segundos: '30', carga: '8' }, valido({ duracaoSegundos: 30, cargaKg: 8 })],
    ['carga opcional vazia', true, { segundos: '30' }, valido({ duracaoSegundos: 30, cargaKg: undefined })],
    ['carga opcional inválida', true, { segundos: '30', carga: '-1' }, cargaInvalida],
    ['duração vem antes da carga', true, { carga: '-1' }, duracaoInvalida],
  ];
  it.each(casos)('%s', (_nome, cargaOpcional, parcial, esperado) => verificar('hold', cargaOpcional, parcial, esperado));
});

describe('validarSerie: cardio', () => {
  const duracaoInvalida = erro('duracao', 'duracaoInvalidaCardio');
  const intensidadeInvalida = erro('intensidade', 'intensidadeInvalida');
  const distanciaInvalida = erro('distancia', 'distanciaInvalida');
  const so = (duracaoSegundos: number, intensidade?: number, distanciaMetros?: number) =>
    valido({ duracaoSegundos, intensidade, distanciaMetros });
  const casos: Caso[] = [
    ['minutos e segundos', { minutos: '2', segundos: '30' }, so(150)],
    ['só minutos', { minutos: '10' }, so(600)],
    ['só segundos, acima de 59', { segundos: '90' }, so(90)],
    ['intensidade e distância com vírgula', { minutos: '1', intensidade: '7,5', distancia: '1200,5' }, so(60, 7.5, 1200.5)],
    ['zeros opcionais valem', { minutos: '1', intensidade: '0', distancia: '0' }, so(60, 0, 0)],
    ['opcionais só com espaços', { minutos: '1', intensidade: ' ', distancia: ' ' }, so(60)],
    ['duração vazia', {}, duracaoInvalida],
    ['duração zero', { minutos: '0', segundos: '0' }, duracaoInvalida],
    ['duração não numérica', { minutos: 'a', segundos: 'b' }, duracaoInvalida],
    ['duração negativa', { segundos: '-5' }, duracaoInvalida],
    ['intensidade negativa', { minutos: '1', intensidade: '-1' }, intensidadeInvalida],
    ['intensidade não numérica', { minutos: '1', intensidade: 'x' }, intensidadeInvalida],
    ['distância negativa', { minutos: '1', distancia: '-1' }, distanciaInvalida],
    ['distância não numérica', { minutos: '1', distancia: 'x' }, distanciaInvalida],
    ['intensidade vem antes da distância', { minutos: '1', intensidade: 'x', distancia: 'x' }, intensidadeInvalida],
    ['duração vem antes de tudo', { intensidade: 'x', distancia: 'x' }, duracaoInvalida],
  ];
  it.each(casos)('%s', (_nome, parcial, esperado) => verificar('cardio', false, parcial, esperado));
});

describe('seriesQueFaltam', () => {
  it.each<[string, number | null, number, number]>([
    ['meta nula', null, 0, 0],
    ['meta nula com séries', null, 3, 0],
    ['nada feito', 3, 0, 3],
    ['parcial', 4, 1, 3],
    ['batida', 3, 3, 0],
    ['passada', 3, 5, 0],
  ])('%s', (_nome, meta, registradas, esperado) => {
    expect(seriesQueFaltam(meta, registradas)).toBe(esperado);
  });
});

const exercicio = (parcial: Partial<ContextoDoConcluir['exercicio']> = {}): ContextoDoConcluir['exercicio'] => ({
  seriesRecomendadas: 2,
  execucoesRecomendadas: null,
  cargaPadrao: null,
  duracaoRecomendadaSegundos: null,
  intensidadeRecomendada: null,
  distanciaRecomendadaMetros: null,
  ...parcial,
});

const contexto = (parcial: Partial<ContextoDoConcluir> = {}): ContextoDoConcluir => ({
  tipo: 'reps_load',
  cargaOpcional: false,
  exercicio: exercicio(),
  valores: digitados(),
  registradas: 0,
  cargasDeHoje: [],
  historico: [],
  ...parcial,
});

const duasVezes = (serie: object) => [serie, serie];

describe('seriesQueSeraoGravadas', () => {
  const prescrito = exercicio({
    cargaPadrao: 30, execucoesRecomendadas: 10, duracaoRecomendadaSegundos: 45,
    intensidadeRecomendada: 6, distanciaRecomendadaMetros: 900,
  });

  it.each<[string, TipoDeRegistro, Partial<ValoresDigitados>, ContextoDoConcluir['exercicio'], object]>([
    ['reps_load com o formulário', 'reps_load', { carga: '22,5', repeticoes: '9' }, prescrito, { cargaKg: 22.5, repeticoes: 9 }],
    ['reps_load inválido usa o prescrito', 'reps_load', { carga: '-1', repeticoes: '0' }, prescrito, { cargaKg: 30, repeticoes: 10 }],
    ['reps_load sem prescrito', 'reps_load', {}, exercicio(), { cargaKg: 0, repeticoes: 1 }],
    ['reps_only digitado', 'reps_only', { repeticoes: '15' }, prescrito, { repeticoes: 15 }],
    ['reps_only vazio usa o prescrito', 'reps_only', {}, prescrito, { repeticoes: 10 }],
    ['reps_only sem prescrito', 'reps_only', {}, exercicio(), { repeticoes: 1 }],
    ['hold digitado', 'hold', { segundos: '20' }, prescrito, { duracaoSegundos: 20 }],
    ['hold vazio usa o prescrito', 'hold', {}, prescrito, { duracaoSegundos: 45 }],
    ['hold sem prescrito', 'hold', { segundos: '0' }, exercicio(), { duracaoSegundos: 30 }],
    ['cardio digitado', 'cardio', { minutos: '1', segundos: '5', intensidade: '7,5', distancia: '100' }, prescrito,
      { duracaoSegundos: 65, intensidade: 7.5, distanciaMetros: 100 }],
    ['cardio vazio usa o prescrito', 'cardio', {}, prescrito, { duracaoSegundos: 45, intensidade: 6, distanciaMetros: 900 }],
    ['cardio negativo usa o prescrito', 'cardio', { intensidade: '-1', distancia: '-1' }, prescrito,
      { duracaoSegundos: 45, intensidade: 6, distanciaMetros: 900 }],
    ['cardio sem prescrito', 'cardio', {}, exercicio(), { duracaoSegundos: 60, intensidade: undefined, distanciaMetros: undefined }],
  ])('%s', (_nome, tipo, parcial, doExercicio, serie) => {
    expect(seriesQueSeraoGravadas(contexto({ tipo, valores: digitados(parcial), exercicio: doExercicio })))
      .toStrictEqual(duasVezes(serie));
  });

  it('meta parcial grava só o que falta; meta batida ou nula, nada', () => {
    expect(seriesQueSeraoGravadas(contexto({ registradas: 1 }))).toHaveLength(1);
    expect(seriesQueSeraoGravadas(contexto({ registradas: 2 }))).toEqual([]);
    expect(seriesQueSeraoGravadas(contexto({ exercicio: exercicio({ seriesRecomendadas: null }) }))).toEqual([]);
  });

  const historico: ExecucaoExercicio[] = [{
    sessaoTreinoId: 's1',
    dataExecucao: '2026-12-01T10:00:00.000Z',
    series: [],
    seriesSoExibicao: [
      { id: 'a', tipoSerie: 'valida', ordem: 1, cargaKg: 4, repeticoes: 12, duracaoSegundos: null },
      { id: 'b', tipoSerie: 'valida', ordem: 2, cargaKg: 6, repeticoes: 12, duracaoSegundos: null },
    ],
  } as unknown as ExecucaoExercicio];

  it('carga opcional: a primeira leva a carga do campo e as demais seguem o histórico', () => {
    const series = seriesQueSeraoGravadas(contexto({
      tipo: 'reps_only', cargaOpcional: true, historico, valores: digitados({ carga: '4', repeticoes: '11' }),
    }));
    expect(series).toStrictEqual([
      { repeticoes: 11, duracaoSegundos: undefined, cargaKg: 4 },
      { repeticoes: 11, duracaoSegundos: undefined, cargaKg: 6 },
    ]);
  });

  it.each<[string, TipoDeRegistro, Partial<ValoresDigitados>, object]>([
    ['reps_only sem nada digitado nem prescrito', 'reps_only', {}, { repeticoes: 1, duracaoSegundos: undefined }],
    ['hold digitado', 'hold', { segundos: '20' }, { repeticoes: undefined, duracaoSegundos: 20 }],
    ['hold vazio', 'hold', {}, { repeticoes: undefined, duracaoSegundos: 30 }],
  ])('carga opcional vazia: %s', (_nome, tipo, parcial, medida) => {
    expect(seriesQueSeraoGravadas(contexto({ tipo, cargaOpcional: true, valores: digitados(parcial) })))
      .toStrictEqual(duasVezes({ ...medida, cargaKg: undefined }));
  });
});

describe('textoDoQueSeraGravado', () => {
  const texto = (parcial: Partial<ContextoDoConcluir>, locale: 'pt-BR' | 'en-US' = 'pt-BR') => {
    const ctx = contexto(parcial);
    return textoDoQueSeraGravado(ctx.tipo, ctx.cargaOpcional, seriesQueSeraoGravadas(ctx), locale, formatNumber);
  };

  it.each<['pt-BR' | 'en-US', string]>([['pt-BR', '22,5 kg × 9'], ['en-US', '22.5 kg × 9']])('reps_load (%s)', (locale, serie) => {
    expect(texto({ valores: digitados({ carga: '22,5', repeticoes: '9' }) }, locale)).toEqual({ count: 2, serie });
  });

  it.each<TipoDeRegistro>(['reps_only', 'hold', 'cardio'])('%s sem carga opcional não descreve a série', (tipo) => {
    expect(texto({ tipo })).toBeNull();
  });

  it('nada a preencher', () => {
    expect(texto({ registradas: 2 })).toBeNull();
    expect(texto({ tipo: 'hold', cargaOpcional: true, registradas: 2 })).toBeNull();
  });

  it('carga opcional com séries iguais diz uma vez só', () => {
    expect(texto({ tipo: 'reps_only', cargaOpcional: true, valores: digitados({ repeticoes: '12' }) }))
      .toEqual({ count: 2, serie: '12 reps · sem carga' });
  });

  it('carga opcional com séries diferentes lista cada uma', () => {
    // Na última sessão a segunda série foi sem carga.
    const historico = [{
      sessaoTreinoId: 's1',
      dataExecucao: '2026-12-01T10:00:00.000Z',
      series: [],
      seriesSoExibicao: [
        { id: 'a', tipoSerie: 'valida', ordem: 1, cargaKg: 2.5, repeticoes: 12, duracaoSegundos: null },
        { id: 'b', tipoSerie: 'valida', ordem: 2, cargaKg: 0, repeticoes: 12, duracaoSegundos: null },
      ],
    }] as unknown as ExecucaoExercicio[];
    expect(texto({ tipo: 'reps_only', cargaOpcional: true, historico, valores: digitados({ carga: '2,5', repeticoes: '12' }) }))
      .toEqual({ count: 2, serie: '2,5 kg × 12 | 12 reps · sem carga' });
  });
});
