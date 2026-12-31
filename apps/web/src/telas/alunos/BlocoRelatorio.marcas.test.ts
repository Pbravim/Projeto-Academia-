import type { RelatorioCicloRecebido } from '@academia/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ConteudoDosRelatorios } from './BlocoRelatorio';

const nada = { feitos: 3, previstos: 0, cumpridos: 0, percentual: null };
const tudo = { feitos: 3, previstos: 3, cumpridos: 3, percentual: 100 };
const linha = (nome: string, semanaInicial: number, semanaFinal: number, over: RelatorioCicloRecebido['aderencia'] = tudo) =>
  ({ nome, objetivo: 'livre' as const, semanaInicial, semanaFinal, series: 1, futuro: false, ...over });
const relatorio = (blocos: RelatorioCicloRecebido['blocos']): RelatorioCicloRecebido => ({
  planoId: 'p', versao: 2, nomePlano: 'Ciclo', atualizadoEm: '2027-02-09T12:00:00.000Z', estado: 'em-andamento',
  inicio: '2027-01-04', fim: null, ate: '2027-02-09', semanasDecorridas: 2, totalSemanas: null, aderencia: nada,
  semanas: [{ numero: 1, parcial: false, ...nada }, { numero: 6, parcial: true, ...nada }],
  blocos, totalSeries: 0, volume: [], cargas: [], medidas: [],
});
const ver = (dados: RelatorioCicloRecebido) => renderToStaticMarkup(createElement(ConteudoDosRelatorios, {
  estado: { dados: { compartilhando: true, relatorios: [dados] }, carregando: false, falha: null }, onTentar: vi.fn(),
}));

describe('relatório no painel: marcas das linhas por bloco', () => {
  it('traduz as marcas e diz que a aderência não está disponível onde os previstos são desconhecidos', () => {
    const saida = ver(relatorio([linha('B ⇤', 1, 8), linha('C ⤼', 1, 1), linha('A ↩?', 1, 4, nada)]));
    expect(saida).toContain('A (antes da mudança do plano): não disponível');
    expect(saida).toContain('C (antes de onde o aluno continuou): 100%');
    expect(saida).toContain('B: 100%');
    expect(saida).toContain('Aderência: não disponível');
    expect(saida).toContain('Semana 1: não disponível');
    expect(saida).toContain('Semana 6: nada previsto');
    expect(saida).not.toMatch(/[↩⤼⇤]/);
  });

  it('sem previstos desconhecidos, os totais seguem como número', () => {
    const saida = ver(relatorio([linha('A ↩', 1, 4)]));
    expect(saida).toContain('A (antes da mudança do plano): 100%');
    expect(saida).toContain('Aderência: nada previsto');
  });
});
