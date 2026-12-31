import { buildValidationPipe } from '../validation';

import { applyPlanos, mapPlano } from './appliers/planos.applier';
import { SyncRequestDto } from './dto/sync-request.dto';

const pipe = buildValidationPipe();
const NOW = '2026-12-29T10:00:00.000Z';
const bloco = (over = {}) => ({ nome: 'Base', objetivo: 'forca', semanas: 4, dias: ['seg', 'qua'], ...over });
const trecho = (over = {}) => ({ de: '2027-01-04', ate: '2027-02-06', inicio: '2027-01-04', blocos: [bloco()], ...over });
const plano = (over = {}) => ({
  id: 'p', nome: 'Ciclo', dataInicio: '2027-02-01', ativo: true, createdAt: NOW, updatedAt: NOW, deletedAt: null, ...over,
});
const asBody = (linha: unknown) => pipe.transform({
  since: null,
  changes: {
    exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [], seriesRegistradas: [],
    registrosPeso: [], userSettings: [], planos: [linha],
  },
}, { type: 'body', metatype: SyncRequestDto });

describe('sync — histórico do início do plano: validação', () => {
  it('aceita o histórico e o entrega como veio', async () => {
    const trechos = [trecho(), trecho({ de: '2027-02-07', ate: '2027-02-06', blocos: [bloco({ semanas: null, dias: [] }), bloco({ dias: null })] })];
    const lido = await asBody(plano({ historicoDoInicio: trechos }));
    expect(lido.changes.planos[0].historicoDoInicio).toEqual(trechos);
  });

  it('aceita a lista vazia e a ausência do campo', async () => {
    expect((await asBody(plano({ historicoDoInicio: [] }))).changes.planos[0].historicoDoInicio).toEqual([]);
    expect((await asBody(plano())).changes.planos[0].historicoDoInicio).toBeUndefined();
  });

  it.each([
    ['nulo', null],
    ['que não é lista', { de: '2027-01-04' }],
    ['com trechos demais', Array.from({ length: 61 }, () => trecho())],
    ['com blocos demais', [trecho({ blocos: Array.from({ length: 21 }, () => bloco()) })]],
    ['com trechos fora de ordem', [trecho({ de: '2027-03-01', ate: '2027-03-07' }), trecho()]],
    ['com trechos sobrepostos', [trecho(), trecho({ de: '2027-02-06', ate: '2027-02-20' })]],
    ['com nome com caractere nulo', [trecho({ blocos: [bloco({ nome: 'a\u0000' })] })]],
    ['com nome com metade de emoji', [trecho({ blocos: [bloco({ nome: 'a\uD800' })] })]],
    ['com lista dentro de lista', [[trecho()]]],
    ['com data que não existe', [trecho({ de: '2027-02-30' })]],
    ['com data fora do formato', [trecho({ inicio: '04/01/2027' })]],
    ['que termina antes de começar', [trecho({ ate: '2027-01-02' })]],
    ['com campo a mais no trecho', [trecho({ nota: 'x' })]],
    ['com campo a mais no bloco', [trecho({ blocos: [bloco({ nota: 'x' })] })]],
    ['com nome longo demais', [trecho({ blocos: [bloco({ nome: 'x'.repeat(256) })] })]],
    ['com objetivo desconhecido', [trecho({ blocos: [bloco({ objetivo: 'emagrecer' })] })]],
    ['com duração zero', [trecho({ blocos: [bloco({ semanas: 0 })] })]],
    ['com duração acima de 52', [trecho({ blocos: [bloco({ semanas: 53 })] })]],
    ['com duração quebrada', [trecho({ blocos: [bloco({ semanas: 1.5 })] })]],
    ['com dia desconhecido', [trecho({ blocos: [bloco({ dias: ['feriado'] })] })]],
    ['com dia repetido', [trecho({ blocos: [bloco({ dias: ['seg', 'seg'] })] })]],
  ])('recusa histórico %s', async (_, historicoDoInicio) => {
    await expect(asBody(plano({ historicoDoInicio }))).rejects.toMatchObject({ status: 400 });
  });
});

describe('sync — histórico do início do plano: gravação', () => {
  const guardado = { userId: 'u1', ...plano({ historicoDoInicio: [trecho()] }) };
  async function aplicar(linha: unknown, existentes: unknown[] = [guardado]) {
    const tx = { plano: { findMany: jest.fn().mockResolvedValue(existentes), upsert: jest.fn() } };
    await applyPlanos({ tx, userId: 'u1', now: new Date(NOW), log: {} } as never, [linha as never]);
    return { gravado: tx.plano.upsert.mock.calls[0][0], busca: tx.plano.findMany.mock.calls[0][0] };
  }

  it('app antigo, sem o campo, não toca no que está guardado', async () => {
    const { gravado } = await aplicar(plano({ updatedAt: '2027-03-01T00:00:00.000Z', nome: 'Outro' }));
    expect(gravado.update.nome).toBe('Outro');
    expect(gravado.update).not.toHaveProperty('historicoDoInicio');
  });

  it('linha mais velha que a guardada não troca o histórico', async () => {
    const { gravado } = await aplicar(plano({ updatedAt: '2026-01-01T00:00:00.000Z', historicoDoInicio: [] }));
    expect(gravado.update.historicoDoInicio).toEqual([trecho()]);
  });

  it('grava o que chega, só na conta de quem enviou', async () => {
    const trechos = [trecho(), trecho({ de: '2027-02-07', ate: '2027-02-20' })];
    const { gravado, busca } = await aplicar(plano({ updatedAt: '2027-03-01T00:00:00.000Z', historicoDoInicio: trechos }));
    expect(busca.where.userId).toBe('u1');
    expect(gravado.where).toEqual({ userId_id: { userId: 'u1', id: 'p' } });
    expect(gravado.create.historicoDoInicio).toEqual(trechos);
  });

  it('o pull devolve o que está guardado, e omite o campo quando não há', () => {
    expect(mapPlano(guardado).historicoDoInicio).toEqual([trecho()]);
    expect(mapPlano({ ...plano(), historicoDoInicio: null })).not.toHaveProperty('historicoDoInicio');
  });
});
