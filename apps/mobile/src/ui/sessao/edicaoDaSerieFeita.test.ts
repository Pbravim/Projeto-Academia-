import { describe, expect, it } from 'vitest';

import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';

import { edicaoMudou, entradaDaEdicao, valoresDaSerieFeita } from './edicaoDaSerieFeita';
import type { TipoDeRegistro, ValoresDigitados } from './formularioDaSerie';

/** #315, fatia 6: editar uma série já feita. */

const serie = (over: Partial<SerieComSegmentos> = {}): SerieComSegmentos => ({
  id: 's1', sessaoExercicioId: 'se', tipoSerie: 'valida', ordem: 1, cargaKg: 40, repeticoes: 10,
  observacao: 'ombro ok', duracaoSegundos: null, distanciaMetros: null, intensidade: null, segmentos: [], ...over,
});
const cardio = serie({ cargaKg: null, repeticoes: null, duracaoSegundos: 605, distanciaMetros: 2000, intensidade: 6 });
const hold = serie({ cargaKg: null, repeticoes: null, duracaoSegundos: 45 });

describe('valoresDaSerieFeita', () => {
  it.each<[TipoDeRegistro, SerieComSegmentos, Partial<ValoresDigitados>]>([
    ['reps_load', serie(), { carga: 40, repeticoes: 10 }],
    ['hold', hold, { carga: '', segundos: '45' }],
    ['cardio', cardio, { minutos: '10', segundos: '5', intensidade: '6', distancia: '2000' }],
  ])('%s abre com o que foi feito', (tipo, feita, esperado) => {
    expect(valoresDaSerieFeita(tipo, feita)).toMatchObject(esperado);
  });
});

describe('edicaoMudou', () => {
  it.each<[TipoDeRegistro, boolean, SerieComSegmentos, Partial<ValoresDigitados>, boolean]>([
    ['reps_load', false, serie(), {}, false],
    ['reps_load', false, serie(), { carga: '40', repeticoes: '10' }, false],
    ['reps_load', false, serie({ cargaKg: 41.3 }), { carga: '41,3' }, false],
    ['reps_load', false, serie(), { carga: '42,5' }, true],
    ['reps_load', false, serie(), { carga: '' }, true],
    ['reps_load', false, serie(), { repeticoes: 11 }, true],
    ['reps_load', false, serie(), { minutos: '3' }, false],
    ['reps_only', false, serie({ cargaKg: null }), { repeticoes: '9' }, true],
    ['reps_only', true, serie({ cargaKg: null }), { carga: '0' }, false],
    ['reps_only', true, serie({ cargaKg: null }), { carga: '5' }, true],
    ['hold', false, hold, { segundos: '50' }, true],
    ['hold', false, hold, {}, false],
    ['cardio', false, cardio, { minutos: '10', segundos: '05' }, false],
    ['cardio', false, cardio, { intensidade: '7' }, true],
    ['cardio', false, cardio, { distancia: '' }, true],
  ])('%s (opcional %s): %#', (tipo, opcional, feita, mudanca, esperado) => {
    const valores = { ...valoresDaSerieFeita(tipo, feita), ...mudanca };
    expect(edicaoMudou(tipo, opcional, feita, valores)).toBe(esperado);
  });
});

describe('entradaDaEdicao', () => {
  it('leva os valores novos e preserva a observação', () => {
    const valores = { ...valoresDaSerieFeita('reps_load', serie()), carga: '42,5' };
    expect(entradaDaEdicao('reps_load', false, serie(), valores))
      .toEqual({ ok: true, entrada: { serieId: 's1', cargaKg: 42.5, repeticoes: 10, observacao: 'ombro ok' } });
  });

  it('sem observação vai nula', () => {
    const feita = serie({ observacao: null });
    const resultado = entradaDaEdicao('reps_load', false, feita, valoresDaSerieFeita('reps_load', feita));
    expect(resultado.ok && resultado.entrada.observacao).toBeNull();
  });

  it('valor que não vale devolve o erro do campo', () => {
    const valores = { ...valoresDaSerieFeita('reps_load', serie()), repeticoes: '' };
    expect(entradaDaEdicao('reps_load', false, serie(), valores))
      .toEqual({ ok: false, erro: { campo: 'repeticoes', chave: 'sessao.detalhe.repsInvalidas' } });
  });
});
