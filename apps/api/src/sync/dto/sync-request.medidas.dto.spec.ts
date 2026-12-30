import { buildValidationPipe } from '../../validation';

import { SyncRequestDto, valoresDeMedidaValidos } from './sync-request.dto';

// O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
const pipe = buildValidationPipe();
const asBody = (value: unknown) => pipe.transform(value, { type: 'body', metatype: SyncRequestDto });

const T = '2026-12-30T10:00:00.000Z';
const emptyChanges = () => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [],
  sessaoExercicios: [], seriesRegistradas: [], registrosPeso: [], userSettings: [],
});
const medida = (over = {}) => ({
  id: 'm1', dataRegistro: T, valores: { 'circ.braco_d': 34.5 }, observacao: null, createdAt: T, updatedAt: T, deletedAt: null, ...over,
});
const corpo = (medidasCorporais: unknown[]) => ({ since: null, changes: { ...emptyChanges(), medidasCorporais } });

describe('SyncRequestDto — medidas corporais', () => {
  it('cliente antigo, sem medidas, continua válido', async () => {
    const result = await asBody({ since: null, changes: emptyChanges() });
    expect(result.changes.medidasCorporais).toBeUndefined();
  });

  it('aceita circunferências e dobras preenchidas, sem alterar os valores', async () => {
    const valores = { 'circ.cintura': 82, 'dobra.supra_iliaca': 14.5, 'circ.coxa_e': 55 };
    const result = await asBody(corpo([medida({ valores })]));
    expect(result.changes.medidasCorporais[0].valores).toEqual(valores);
  });

  it.each([
    ['vazio', {}],
    ['lista', [1, 2]],
    ['nulo', null],
    ['ausente', undefined],
    ['chave desconhecida', { peso: 80 }],
    ['chave com maiúscula', { 'circ.Cintura': 80 }],
    ['zero', { 'circ.cintura': 0 }],
    ['negativo', { 'circ.cintura': -1 }],
    ['acima do limite', { 'circ.cintura': 501 }],
    ['texto', { 'circ.cintura': '80' }],
  ])('recusa valores: %s', async (_nome, valores) => {
    await expect(asBody(corpo([medida({ valores })]))).rejects.toThrow();
  });

  it('recusa mais de 60 medidas e número não finito', () => {
    const muitas = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`circ.m${i}`, 10]));
    expect(valoresDeMedidaValidos(muitas)).toBe(false);
    delete muitas['circ.m60'];
    expect(valoresDeMedidaValidos(muitas)).toBe(true);
    expect(valoresDeMedidaValidos({ 'circ.cintura': Infinity })).toBe(false);
  });

  it('exclusão pode vir sem valores; medição viva, não', async () => {
    const result = await asBody(corpo([medida({ valores: {}, deletedAt: T })]));
    expect(result.changes.medidasCorporais[0].valores).toEqual({});
    await expect(asBody(corpo([medida({ valores: { peso: 1 }, deletedAt: T })]))).rejects.toThrow();
  });

  it('recusa data inválida e campo desconhecido', async () => {
    await expect(asBody(corpo([medida({ dataRegistro: 'ontem' })]))).rejects.toThrow();
    await expect(asBody(corpo([medida({ gordura: 12 })]))).rejects.toThrow();
  });
});
