import type { SyncChanges } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { dividirEmLotes } from './lotesDoPush';

const vazio = (): SyncChanges => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});
const linhas = (prefixo: string, n: number, texto = '') => Array.from({ length: n }, (_, i) => ({ id: `${prefixo}-${i}`, texto })) as never[];
const bytes = (lote: SyncChanges) => new TextEncoder().encode(JSON.stringify({ since: '2026-12-31T10:00:00.000Z', changes: lote })).length;
const ids = (lotes: SyncChanges[]) => lotes.flatMap((lote) => Object.values(lote).flat().map((linha) => (linha as { id: string }).id));

describe('dividirEmLotes', () => {
  it('sem nada por enviar ainda há um pedido, que busca o que mudou no servidor', () => {
    expect(dividirEmLotes(vazio())).toEqual([vazio()]);
  });

  it('o que cabe vai num pedido só', () => {
    const tudo = { ...vazio(), treinos: linhas('t', 2), seriesRegistradas: linhas('s', 3) };
    expect(dividirEmLotes(tudo)).toEqual([tudo]);
  });

  it('nenhum lote passa do limite de bytes, contando acentos e emoji como o servidor conta', () => {
    const lotes = dividirEmLotes({ ...vazio(), registrosPeso: linhas('p', 60, 'ção€😀'.repeat(20)) }, { bytes: 4_000, linhas: 1_000 });
    expect(lotes.length).toBeGreaterThan(1);
    for (const lote of lotes) expect(bytes(lote)).toBeLessThanOrEqual(4_000);
    expect(ids(lotes)).toEqual(linhas('p', 60).map((l: { id: string }) => l.id));
  });

  it('nenhum lote passa do limite de linhas', () => {
    const lotes = dividirEmLotes({ ...vazio(), seriesRegistradas: linhas('s', 25) }, { bytes: 1_000_000, linhas: 10 });
    expect(lotes.map((lote) => lote.seriesRegistradas.length)).toEqual([10, 10, 5]);
  });

  it('pais antes dos filhos, sem perder nem repetir linha', () => {
    const lotes = dividirEmLotes({
      ...vazio(), seriesRegistradas: linhas('serie', 2), serieSegmentos: linhas('segmento', 2), sessaoExercicios: linhas('se', 2),
      sessaoTreinos: linhas('sessao', 2), treinoExercicios: linhas('te', 2), treinos: linhas('treino', 2), exercises: linhas('ex', 2),
    }, { bytes: 1_000_000, linhas: 3 });
    expect(ids(lotes)).toEqual(['ex', 'treino', 'te', 'sessao', 'se', 'serie', 'segmento'].flatMap((p) => [`${p}-0`, `${p}-1`]));
  });

  it('linha maior que o limite vai sozinha, em vez de travar o envio', () => {
    const lotes = dividirEmLotes({
      ...vazio(), registrosPeso: [...linhas('a', 1), ...linhas('grande', 1, 'x'.repeat(5_000)), ...linhas('b', 1)],
    }, { bytes: 2_000, linhas: 100 });
    expect(lotes.map((lote) => ids([lote]))).toEqual([['a-0'], ['grande-0'], ['b-0']]);
  });

  it('o plano e os blocos nunca se separam', () => {
    const lotes = dividirEmLotes({
      ...vazio(), treinos: linhas('t', 9), medidasCorporais: linhas('m', 1), planos: linhas('p', 2), planoBlocos: linhas('b', 6),
    }, { bytes: 1_000_000, linhas: 5 });
    const comPlano = lotes.filter((lote) => lote.planos || lote.planoBlocos);
    expect(comPlano).toHaveLength(1);
    expect(comPlano[0]).toMatchObject({ planos: linhas('p', 2), planoBlocos: linhas('b', 6) });
    expect(lotes.indexOf(comPlano[0])).toBe(lotes.length - 1);
  });

  it('campo que servidor antigo não conhece só aparece no lote que o usa', () => {
    const lotes = dividirEmLotes({ ...vazio(), treinos: linhas('t', 4), medidasCorporais: linhas('m', 1), planos: [], planoBlocos: [] }, { bytes: 1_000_000, linhas: 4 });
    expect(lotes[0]).not.toHaveProperty('medidasCorporais');
    expect(lotes[1].medidasCorporais).toHaveLength(1);
    for (const lote of lotes) expect(lote).not.toHaveProperty('planos');
  });
});
