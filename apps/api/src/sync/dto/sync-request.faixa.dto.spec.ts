import { buildValidationPipe } from '../../validation';

import { SyncRequestDto } from './sync-request.dto';

// O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
const pipe = buildValidationPipe();
const asBody = (value: unknown) => pipe.transform(value, { type: 'body', metatype: SyncRequestDto });

const NOW = '2026-12-30T10:00:00.000Z';
const emptyChanges = () => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [],
  sessaoExercicios: [], seriesRegistradas: [], registrosPeso: [], userSettings: [],
});
const treinoExercicio = (over = {}) => ({
  id: 'te1', treinoId: 't1', exercicioId: 'ex1', ordem: 1,
  seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null,
  tempoDescansoSegundos: null, metodo: 'tradicional', grupoId: null,
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  updatedAt: NOW, deletedAt: null, ...over,
});
const corpo = (linha: unknown) => ({ since: null, changes: { ...emptyChanges(), treinoExercicios: [linha] } });

describe('SyncRequestDto — faixa de repetições e esforço alvo', () => {
  it('cliente antigo, sem os campos novos, continua válido', async () => {
    const result = await asBody(corpo(treinoExercicio()));
    expect(result.changes.treinoExercicios[0].execucoesMaximas).toBeUndefined();
    expect(result.changes.treinoExercicios[0].rirAlvo).toBeUndefined();
  });

  it('aceita teto da faixa e esforço alvo, inclusive nulos', async () => {
    const comValores = await asBody(corpo(treinoExercicio({ execucoesMaximas: 12, rirAlvo: 2 })));
    expect(comValores.changes.treinoExercicios[0]).toMatchObject({ execucoesMaximas: 12, rirAlvo: 2 });
    const nulos = await asBody(corpo(treinoExercicio({ execucoesMaximas: null, rirAlvo: null })));
    expect(nulos.changes.treinoExercicios[0]).toMatchObject({ execucoesMaximas: null, rirAlvo: null });
    const zero = await asBody(corpo(treinoExercicio({ rirAlvo: 0 })));
    expect(zero.changes.treinoExercicios[0].rirAlvo).toBe(0);
  });

  it.each([
    ['teto zero', { execucoesMaximas: 0 }],
    ['teto fracionado', { execucoesMaximas: 10.5 }],
    ['teto em texto', { execucoesMaximas: '12' }],
    ['esforço negativo', { rirAlvo: -1 }],
    ['esforço acima de 5', { rirAlvo: 6 }],
  ])('rejeita %s', async (_nome, over) => {
    await expect(asBody(corpo(treinoExercicio(over)))).rejects.toMatchObject({ status: 400 });
  });
});
