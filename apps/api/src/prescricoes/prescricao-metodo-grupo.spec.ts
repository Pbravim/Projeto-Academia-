import { BadRequestException } from '@nestjs/common';

import { buildValidationPipe } from '../validation';

import { recomendacaoCompativel, recomendacoesPorExercicio, validarGrupos } from './prescricao-recomendacoes';
import { PublicarPrescricaoDto } from './prescricoes.dto';

// O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
const pipe = buildValidationPipe();
const asBody = (value: unknown) => pipe.transform(value, { type: 'body', metatype: PublicarPrescricaoDto });
const ficha = (recomendacao: Record<string, unknown>) => ({
  id: '5f0c9a52-6a37-4d4e-9d0f-1c5b9f3d7a11', vinculoId: '0b1f4a1e-9f0e-4d55-8a35-0f6d1d2c3b4a', nome: 'Ficha A',
  exercicioIds: ['supino'], recomendacoes: [{ exercicioId: 'supino', ...recomendacao }],
});

describe('prescrição: método, grupo e faixa de repetições — entrada', () => {
  it('ficha antiga, sem os campos novos, continua válida e sai igual', async () => {
    const corpo = await asBody(ficha({ series: 3, repeticoes: 10, cargaKg: 40 }));
    expect(corpo.recomendacoes[0]).toEqual({ exercicioId: 'supino', series: 3, repeticoes: 10, cargaKg: 40 });
  });

  it('aceita faixa de repetições, método e grupo', async () => {
    const corpo = await asBody(ficha({ series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 }));
    expect(corpo.recomendacoes[0]).toMatchObject({ repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 });
  });

  it.each([
    ['método desconhecido', { metodo: 'superset' }],
    ['método "normal" (é a ausência do campo)', { metodo: 'normal' }],
    ['método que não é texto', { metodo: 1 }],
    ['grupo zero', { grupo: 0 }],
    ['grupo acima do limite', { grupo: 51 }],
    ['grupo fracionado', { grupo: 1.5 }],
    ['grupo como texto', { grupo: 'A' }],
    ['teto da faixa abaixo de 2', { repeticoesMax: 1 }],
    ['teto da faixa fracionado', { repeticoesMax: 10.5 }],
    ['campo desconhecido', { rir: 2 }],
  ])('recusa %s', async (_nome, recomendacao) => {
    await expect(asBody(ficha(recomendacao))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('prescrição: método e faixa compatíveis com o tipo do exercício', () => {
  it('guarda os campos novos junto com os antigos', () => {
    const valores = { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'piramide', grupo: 2 };
    expect(recomendacaoCompativel('reps_load', valores)).toEqual(valores);
  });

  it('a recomendação chega ao exercício sem os campos indefinidos', () => {
    const porId = recomendacoesPorExercicio({
      nome: 'A', exercicioIds: ['x'], recomendacoes: [{ exercicioId: 'x', series: 3, metodo: 'rest_pause', grupo: undefined, repeticoesMax: undefined }],
    });
    expect(porId.get('x')).toEqual({ series: 3, metodo: 'rest_pause' });
  });

  it.each([
    ['teto sem piso', 'reps_load', { repeticoesMax: 12 }],
    ['teto igual ao piso', 'reps_load', { repeticoes: 10, repeticoesMax: 10 }],
    ['teto menor que o piso', 'reps_only', { repeticoes: 12, repeticoesMax: 8 }],
    ['faixa em exercício por tempo', 'hold', { duracaoSegundos: 30, repeticoesMax: 12 }],
    ['drop-set sem carga (só repetições)', 'reps_only', { metodo: 'drop_set' }],
    ['pirâmide sem carga (só repetições)', 'reps_only', { metodo: 'piramide' }],
    ['método em cardio', 'cardio', { metodo: 'rest_pause' }],
    ['método em isometria', 'hold', { metodo: 'drop_set' }],
  ] as const)('recusa %s', (_nome, tipo, valores) => {
    expect(() => recomendacaoCompativel(tipo, valores)).toThrow(BadRequestException);
  });

  it('rest-pause vale com e sem carga; grupo vale em qualquer tipo', () => {
    expect(recomendacaoCompativel('reps_only', { metodo: 'rest_pause' })).toEqual({ metodo: 'rest_pause' });
    expect(recomendacaoCompativel('reps_load', { metodo: 'rest_pause' })).toEqual({ metodo: 'rest_pause' });
    expect(recomendacaoCompativel('cardio', { grupo: 1 })).toEqual({ grupo: 1 });
    expect(recomendacaoCompativel('hold', { grupo: 1, duracaoSegundos: 30 })).toEqual({ grupo: 1, duracaoSegundos: 30 });
  });
});

describe('prescrição: grupos (bi-set, tri-set, circuito)', () => {
  const u = undefined;

  it.each([
    ['ficha sem grupos', [u, u, u]],
    ['ficha vazia', []],
    ['um bi-set', [1, 1, u]],
    ['tri-set no fim', [u, 2, 2, 2]],
    ['dois grupos seguidos', [1, 1, 2, 2]],
    ['grupos separados por exercício solto', [3, 3, u, 1, 1]],
    ['circuito com a ficha inteira', [7, 7, 7, 7]],
  ])('aceita %s', (_nome, grupos) => {
    expect(() => validarGrupos(grupos)).not.toThrow();
  });

  it.each([
    ['grupo de um exercício só', [1, u, u]],
    ['grupo de um só no fim', [u, u, 4]],
    ['grupo de um só entre outros grupos', [1, 1, 2, 3, 3]],
    ['mesmo número em dois trechos', [1, 1, u, 1, 1]],
    ['mesmo número separado por outro grupo', [1, 1, 2, 2, 1, 1]],
    ['grupo partido por exercício solto', [1, u, 1]],
  ])('recusa %s', (_nome, grupos) => {
    expect(() => validarGrupos(grupos)).toThrow(BadRequestException);
  });
});
