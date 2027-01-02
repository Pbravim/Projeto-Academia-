import { describe, expect, it } from 'vitest';

import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';
import type { SessaoExercicioPrimitives } from '../../domain/sessoes/entities/SessaoExercicio';

import { KG_VALUES } from './cargaValues';
import {
  aoChegarCargaDoHistorico, aoChegarRepsDoHistorico, aoMudarSeries, comErroDeCarga, envioFalhou, type EstadoDoFormulario,
  iniciar, marcarCargaEnviada, mudar, passo, rolarCarga, rolarReps, usar, usarSeletor, usarTexto, valoresDigitados,
} from './estadoDoFormulario';

const exercicio = (over: Partial<SessaoExercicioPrimitives> = {}) => ({
  id: 'se1', exercicioId: 'ex1', trackingTypeSnapshot: 'reps_load', cargaPadrao: 40, execucoesRecomendadas: 10,
  duracaoRecomendadaSegundos: null, intensidadeRecomendada: null, distanciaRecomendadaMetros: null, ...over,
}) as unknown as SessaoExercicioPrimitives;

const serie = (over: Record<string, unknown> = {}) => ({
  id: 'a', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 60, repeticoes: 8, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
}) as unknown as SerieComSegmentos;

const historico = (cargaKg: number | null): ExecucaoExercicio[] => [{
  sessaoTreinoId: 'x', dataExecucao: '2026-05-01', nomeSnapshot: 'se1', series: [serie({ id: 'h', cargaKg })],
}] as unknown as ExecucaoExercicio[];

const abrir = (over: Partial<SessaoExercicioPrimitives> = {}, series: SerieComSegmentos[] = []) =>
  iniciar(exercicio(over), series, [], 'pt-BR');

/** Carga opcional: punho (seed-ex-285) é `reps_only` que aceita peso. */
const opcional = { exercicioId: 'seed-ex-285', trackingTypeSnapshot: 'reps_only', cargaPadrao: null };

describe('iniciar', () => {
  it.each([
    ['reps_load prescrito', {}, [], { cargaModo: 'carousel', cargaTexto: '40', repsModo: 'carousel', repsIndice: 9, repsTexto: '10', cargaMexida: false, repsMexidas: false }],
    ['reps_load sem prescrição', { cargaPadrao: null, execucoesRecomendadas: null }, [], { cargaIndice: 0, cargaTexto: '', repsIndice: 7, repsTexto: '8', repsSoTexto: '' }],
    ['reps_load com última série', {}, [serie()], { cargaTexto: '60', repsTexto: '8', cargaMexida: true, repsMexidas: true }],
    ['última série fora do seletor', {}, [serie({ cargaKg: 41.3, repeticoes: 35 })], { cargaModo: 'text', cargaTexto: '41.3', repsModo: 'text', repsTexto: '35' }],
    ['carga prescrita fora do seletor', { cargaPadrao: 41.3 }, [], { cargaModo: 'text', cargaTexto: '41.3', pediuDigitar: false }],
    ['cardio', { trackingTypeSnapshot: 'cardio', duracaoRecomendadaSegundos: 95, intensidadeRecomendada: 5, distanciaRecomendadaMetros: 400 }, [], { duracaoMin: '1', duracaoSeg: '35', intensidade: '5', distancia: '400' }],
    ['hold', { trackingTypeSnapshot: 'hold', duracaoRecomendadaSegundos: 45 }, [], { holdSeg: '45' }],
    ['reps_only', { trackingTypeSnapshot: 'reps_only' }, [], { repsSoTexto: '10' }],
    ['carga opcional, na vírgula', { ...opcional, cargaPadrao: 2.5 }, [], { cargaTexto: '2,5' }],
  ])('%s', (_caso, over, series, esperado) => {
    expect(abrir(over as Partial<SessaoExercicioPrimitives>, series)).toMatchObject(esperado);
  });

  it('é serializável', () => {
    const estado = abrir();
    expect(JSON.parse(JSON.stringify(estado))).toEqual(estado);
  });
});

describe('mudar, rolar e passo', () => {
  it.each([
    ['carga', 'cargaTexto'], ['reps', 'repsTexto'], ['repsSo', 'repsSoTexto'], ['duracaoMin', 'duracaoMin'],
    ['duracaoSeg', 'duracaoSeg'], ['hold', 'holdSeg'], ['intensidade', 'intensidade'], ['distancia', 'distancia'],
  ] as const)('%s escreve em %s e tira o zero à esquerda só ao digitar sobre "0"', (campo, chave) => {
    const zerado = mudar(abrir(), campo, '0');
    expect(mudar(zerado, campo, '04')[chave]).toBe('4');
    expect(mudar(mudar(abrir(), campo, '15'), campo, '05')[chave]).toBe('05');
  });

  it('marca como mexido só o que a pessoa mexeu', () => {
    expect(mudar(abrir(), 'carga', '50')).toMatchObject({ cargaMexida: true, repsMexidas: false, cargaDigitada: { enviadaCom: null } });
    expect(mudar(abrir(), 'reps', '5')).toMatchObject({ cargaMexida: false, repsMexidas: true, cargaDigitada: null });
    expect(mudar(abrir(), 'intensidade', '5')).toMatchObject({ cargaMexida: false, repsMexidas: false });
    expect(rolarCarga(abrir(), 3)).toMatchObject({ cargaIndice: 3, cargaMexida: true });
    expect(rolarReps(abrir(), 3)).toMatchObject({ repsIndice: 3, repsMexidas: true });
  });

  it('digitar a carga limpa o erro', () => {
    expect(mudar(comErroDeCarga(abrir(), 'ruim'), 'carga', '1').cargaErro).toBeNull();
  });

  it.each([['40', 2.5, '42.5'], ['2', -5, '0'], ['', 2.5, '2.5'], ['0,2', 2.5, '2.7']])('passo: %s %s → %s', (de, delta, para) => {
    expect(passo(mudar(abrir(), 'carga', de), delta)).toMatchObject({ cargaTexto: para, cargaMexida: true });
  });

  it('alternar de modo leva o valor junto e não conta como mexido', () => {
    const digitando = usarTexto(usarTexto(abrir(), 'carga'), 'reps');
    expect(digitando).toMatchObject({ cargaModo: 'text', repsModo: 'text', pediuDigitar: true, cargaMexida: false, repsMexidas: false });
    expect(digitando.cargaTexto).toBe(String(KG_VALUES[digitando.cargaIndice]));
    const rolando = usarSeletor(usarSeletor(mudar(mudar(digitando, 'carga', '50'), 'reps', '12'), 'carga'), 'reps');
    expect(rolando).toMatchObject({ cargaModo: 'carousel', repsModo: 'carousel', repsIndice: 11 });
    expect(KG_VALUES[rolando.cargaIndice]).toBe(50);
  });

  it('voltar ao seletor com texto inválido mantém a posição', () => {
    const antes = abrir();
    const depois = usarSeletor(usarSeletor(mudar(mudar(antes, 'carga', 'x'), 'reps', '31'), 'carga'), 'reps');
    expect([depois.cargaIndice, depois.repsIndice]).toEqual([antes.cargaIndice, antes.repsIndice]);
  });
});

describe('usar sugestão', () => {
  it('+2,5 kg: digitado, com o teclado, e a carga conta como mexida', () => {
    expect(usar(abrir(), { origem: 'progressao', cargaKg: 42.5 })).toMatchObject({
      cargaModo: 'text', cargaTexto: '42.5', pediuDigitar: true, cargaMexida: true, repsMexidas: false,
    });
  });

  it('do bloco: fica no seletor quando cabe', () => {
    const estado = usar(abrir(), { origem: 'bloco', cargaKg: 50, repeticoes: 6 });
    expect(estado).toMatchObject({
      cargaModo: 'carousel', cargaTexto: '50', repsModo: 'carousel', repsIndice: 5, repsTexto: '6',
      pediuDigitar: false, cargaMexida: true, repsMexidas: true,
    });
    expect(KG_VALUES[estado.cargaIndice]).toBe(50);
  });

  it('do bloco: vira texto quando não cabe', () => {
    expect(usar(abrir(), { origem: 'bloco', cargaKg: 41.3, repeticoes: 40 })).toMatchObject({
      cargaModo: 'text', cargaTexto: '41.3', repsModo: 'text', repsTexto: '40', pediuDigitar: false,
    });
  });
});

describe('histórico que chega depois', () => {
  it('preenche o que ainda não foi mexido', () => {
    const estado = aoChegarRepsDoHistorico(aoChegarCargaDoHistorico(abrir({ cargaPadrao: null }), 30), 12);
    expect(estado).toMatchObject({ cargaTexto: '30', repsIndice: 11, repsTexto: '12', cargaMexida: false, repsMexidas: false });
    expect(KG_VALUES[estado.cargaIndice]).toBe(30);
  });

  it.each([
    ['mexido no seletor', (e: EstadoDoFormulario) => rolarReps(rolarCarga(e, 3), 3)],
    ['digitado', (e: EstadoDoFormulario) => mudar(mudar(e, 'carga', '5'), 'reps', '5')],
    ['sem referência', (e: EstadoDoFormulario) => e],
  ])('não troca: %s', (caso, preparar) => {
    const antes = preparar(abrir({ cargaPadrao: null }));
    const [carga, reps] = caso === 'sem referência' ? [null, null] : [30, 12];
    expect(aoChegarRepsDoHistorico(aoChegarCargaDoHistorico(antes, carga), reps)).toBe(antes);
  });

  it.each([0, 31])('repetições %s não cabem no seletor e são ignoradas', (reps) => {
    const antes = abrir();
    expect(aoChegarRepsDoHistorico(antes, reps)).toBe(antes);
  });

  it('carga opcional: iniciar já propõe a do histórico', () => {
    expect(iniciar(exercicio(opcional), [], historico(4), 'pt-BR').cargaTexto).toBe('4');
  });
});

describe('carga opcional digitada', () => {
  const digitada = () => mudar(abrir(opcional), 'carga', '2,5');

  it('sem série nova, a proposta não troca o que foi digitado', () => {
    const antes = digitada();
    expect(aoMudarSeries(antes, 9, 0, 'pt-BR')).toBe(antes);
  });

  it('a série gravada consome o digitado e entra a proposta', () => {
    const enviada = marcarCargaEnviada(digitada(), 0);
    expect(aoMudarSeries(enviada, 2.5, 1, 'pt-BR')).toMatchObject({ cargaTexto: '2,5', cargaDigitada: null, cargaErro: null });
    expect(aoMudarSeries(enviada, null, 1, 'pt-BR').cargaTexto).toBe('');
  });

  it('a falha de gravação devolve o digitado à espera', () => {
    const falhou = envioFalhou(marcarCargaEnviada(digitada(), 0));
    expect(aoMudarSeries(falhou, 9, 1, 'pt-BR')).toBe(falhou);
  });

  it('desfazer uma série apagada não consome o digitado', () => {
    const enviada = marcarCargaEnviada(digitada(), 2);
    expect(aoMudarSeries(enviada, 9, 2, 'pt-BR')).toBe(enviada);
  });

  it('marcar ou falhar sem nada digitado não inventa marca', () => {
    const antes = abrir(opcional);
    expect(marcarCargaEnviada(antes, 0)).toBe(antes);
    expect(envioFalhou(antes)).toBe(antes);
  });
});

describe('valoresDigitados', () => {
  it('reps_load no seletor manda números; digitado, textos', () => {
    expect(valoresDigitados(abrir(), 'reps_load', false)).toMatchObject({ carga: 40, repeticoes: 10 });
    const texto = usarTexto(usarTexto(abrir(), 'carga'), 'reps');
    expect(valoresDigitados(texto, 'reps_load', false)).toMatchObject({ carga: '40', repeticoes: '10' });
  });

  it('carga opcional vai sempre como texto e cada tipo lê o seu campo', () => {
    const estado = mudar(mudar(mudar(abrir(opcional), 'carga', '2,5'), 'repsSo', '15'), 'hold', '20');
    expect(valoresDigitados(estado, 'reps_only', true)).toMatchObject({ carga: '2,5', repeticoes: '15' });
    expect(valoresDigitados(estado, 'hold', true).segundos).toBe('20');
    expect(valoresDigitados(mudar(estado, 'duracaoSeg', '7'), 'cardio', false).segundos).toBe('7');
  });
});
