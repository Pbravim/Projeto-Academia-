import { buildValidationPipe } from '../../validation';

import { SyncRequestDto } from './sync-request.dto';

// O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
const pipe = buildValidationPipe();
const asBody = (value: unknown) => pipe.transform(value, { type: 'body', metatype: SyncRequestDto });

const NOW = '2026-12-29T10:00:00.000Z';
const emptyChanges = () => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [],
  sessaoExercicios: [], seriesRegistradas: [], registrosPeso: [], userSettings: [],
});
const plano = (over = {}) => ({
  id: 'plano-padrao', nome: 'Meu plano', dataInicio: '2026-12-28', ativo: true, createdAt: NOW, updatedAt: NOW, deletedAt: null, ...over,
});
const bloco = (over = {}) => ({
  id: 'bloco-padrao', planoId: 'plano-padrao', ordem: 1, nome: 'Bloco 1', objetivo: 'hipertrofia', semanas: 4,
  regra: 'dupla', regraParams: null, updatedAt: NOW, deletedAt: null,
  semana: { seg: 'tr-a', ter: null, qua: null, qui: null, sex: null, sab: null, dom: null }, ...over,
});
const corpo = (planos: unknown[], planoBlocos: unknown[]) => ({ since: null, changes: { ...emptyChanges(), planos, planoBlocos } });

describe('SyncRequestDto — plano em blocos', () => {
  it('cliente antigo, sem planos nem blocos, continua válido', async () => {
    const result = await asBody({ since: null, changes: emptyChanges() });
    expect(result.changes.planos).toBeUndefined();
    expect(result.changes.planoBlocos).toBeUndefined();
  });

  it('aceita plano e bloco válidos', async () => {
    const result = await asBody(corpo([plano()], [bloco()]));
    expect(result.changes.planos[0].dataInicio).toBe('2026-12-28');
    expect(result.changes.planoBlocos[0].semana.seg).toBe('tr-a');
  });

  it('aceita plano sem calendário e bloco sem fim', async () => {
    const result = await asBody(corpo([plano({ dataInicio: null })], [bloco({ semanas: null })]));
    expect(result.changes.planos[0].dataInicio).toBeNull();
    expect(result.changes.planoBlocos[0].semanas).toBeNull();
  });

  it.each([
    ['data de início fora do formato', [plano({ dataInicio: '28/12/2026' })], []],
    ['plano sem nome', [plano({ nome: undefined })], []],
    ['objetivo desconhecido', [plano()], [bloco({ objetivo: 'emagrecer' })]],
    ['regra desconhecida', [plano()], [bloco({ regra: 'aleatoria' })]],
    ['duração zero', [plano()], [bloco({ semanas: 0 })]],
    ['duração acima de 52 semanas', [plano()], [bloco({ semanas: 53 })]],
    ['bloco sem semana', [plano()], [bloco({ semana: undefined })]],
    ['dia da semana que não é texto', [plano()], [bloco({ semana: { seg: 7 } })]],
    ['bloco sem plano', [plano()], [bloco({ planoId: '' })]],
    ['campo do servidor mandado pelo cliente', [plano({ userId: 'outro' })], []],
  ])('rejeita %s', async (_caso, planos, planoBlocos) => {
    await expect(asBody(corpo(planos, planoBlocos))).rejects.toThrow();
  });
});
