import { describe, expect, it } from 'vitest';

import type { SerieComSegmentos } from '../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../domain/historico/repositories/HistoricoRepository';

import { type EntradaDasLinhas, type LinhaDaTabela, montarLinhas } from './linhasDaTabela';

/** #315, fatia 6: as linhas da tabela "última vez × hoje". */

const serie = (ordem: number, over: Partial<SerieComSegmentos> = {}): SerieComSegmentos => ({
  id: `s${ordem}`, sessaoExercicioId: 'se', tipoSerie: 'valida', ordem, cargaKg: 40, repeticoes: 10,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null, segmentos: [], ...over,
});

const passada = (series: [number, number][], soExibicao?: ExecucaoExercicio['seriesSoExibicao']): ExecucaoExercicio[] => [{
  sessaoTreinoId: 'antes', dataExecucao: '2026-12-20T10:00:00Z', nomeSnapshot: 'Supino',
  series: series.map(([cargaKg, repeticoes], i) => ({
    id: `a${i}`, ordem: i + 1, tipoSerie: 'valida' as const, cargaKg, repeticoes, observacao: null,
  })),
  seriesSoExibicao: soExibicao,
}];

const HISTORICO = passada([[37.5, 10], [40, 10], [40, 8]]);

const montar = (over: Partial<EntradaDasLinhas> = {}) => montarLinhas({
  series: [], meta: 3, historico: HISTORICO, tipo: 'reps_load', cargaOpcional: false,
  realizado: false, editandoId: null, locale: 'pt-BR', ...over,
});

const resumo = (linhas: LinhaDaTabela[]) => linhas.map((l) => `${l.numero}:${l.estado}:${l.formato}`);

describe('montarLinhas: quais linhas', () => {
  it.each<[string, Partial<EntradaDasLinhas>, string[]]>([
    ['sem séries, meta 3', {}, ['1:atual:aberto', '2:futura:colunas', '3:futura:colunas']],
    ['2 de 3', { series: [serie(1), serie(2)] }, ['1:feita:colunas', '2:feita:colunas', '3:atual:aberto']],
    ['meta batida: ainda dá para registrar além', { series: [serie(1), serie(2), serie(3)] },
      ['1:feita:colunas', '2:feita:colunas', '3:feita:colunas', '4:atual:aberto']],
    ['sem meta não há futuras', { meta: null, series: [serie(1)] }, ['1:feita:colunas', '2:atual:aberto']],
    ['concluído: só as feitas', { realizado: true, series: [serie(1)] }, ['1:feita:colunas']],
    ['concluído sem séries', { realizado: true }, []],
    ['editando a série 1: ela abre e a atual fecha', { series: [serie(1), serie(2)], editandoId: 's1' },
      ['1:editando:aberto', '2:feita:colunas', '3:atual:colunas']],
    ['edição de série que já não existe não fecha a atual', { series: [serie(1)], editandoId: 'sumiu' },
      ['1:feita:colunas', '2:atual:aberto', '3:futura:colunas']],
    ['concluído não abre edição', { realizado: true, series: [serie(1)], editandoId: 's1' }, ['1:feita:colunas']],
  ])('%s', (_nome, over, esperado) => {
    expect(resumo(montar(over))).toEqual(esperado);
  });

  it('ordena pela ordem gravada e numera pela posição', () => {
    const linhas = montar({ meta: null, series: [serie(5, { cargaKg: 50 }), serie(2)] });
    expect(linhas.map((l) => [l.numero, l.serie?.id])).toEqual([[1, 's2'], [2, 's5'], [3, undefined]]);
  });
});

describe('montarLinhas: última vez × hoje', () => {
  it('cada linha traz a série de mesma posição na última sessão', () => {
    const linhas = montar({ series: [serie(1)], meta: 4 });
    expect(linhas.map((l) => l.anterior)).toEqual(['37,5 kg × 10', '40 kg × 10', '40 kg × 8', null]);
    expect(linhas.map((l) => l.hoje)).toEqual(['40 kg × 10', null, null, null]);
  });

  it.each<[string, ExecucaoExercicio[] | null]>([['carregando', null], ['sem histórico', []]])(
    '%s: sem "última vez", sem comparação e sem recorde', (_nome, historico) => {
      const [feita, atual] = montar({ series: [serie(1)], historico });
      expect([feita.anterior, atual.anterior]).toEqual([null, null]);
      expect(feita.detalhe?.comparacao).toBeUndefined();
      expect(feita.detalhe?.recorde).toBe(false);
    });

  it('feita: comparação curta, recorde, observação e degraus na ordem', () => {
    const segmento = (ordem: number, cargaKg: number) => ({ id: `g${ordem}`, serieId: 's1', ordem, cargaKg, repeticoes: 6, descansoSegundos: null });
    const [feita] = montar({ series: [serie(1, { cargaKg: 45, observacao: 'leve', segmentos: [segmento(2, 20), segmento(1, 30)] })] });
    expect(feita.detalhe).toEqual({
      recorde: true, observacao: 'leve', degraus: ['30 kg × 6', '20 kg × 6'],
      comparacao: { tendencia: 'acima', texto: '↑ acima' },
    });
  });

  it('em inglês a comparação sai traduzida e o número no formato do idioma', () => {
    const [feita] = montar({ locale: 'en-US', series: [serie(1, { cargaKg: 30 })] });
    expect(feita.anterior).toBe('37.5 kg × 10');
    expect(feita.detalhe?.comparacao?.texto).toBe('↓ lower');
  });

  it('a atual fechada mostra o valor proposto no formulário', () => {
    const valores = { carga: '42,5', repeticoes: 9, minutos: '', segundos: '', intensidade: '', distancia: '' };
    const linhas = montar({ series: [serie(1)], editandoId: 's1', valoresDaAtual: valores });
    expect(linhas[1].hoje).toBe('42,5 kg × 9');
    expect(montar({ series: [serie(1)], editandoId: 's1', valoresDaAtual: { ...valores, carga: 'x' } })[1].hoje).toBeNull();
  });
});

describe('montarLinhas: cada tipo de registro', () => {
  const soExibicao = (over: Record<string, unknown>) => passada([], [{
    id: 'a', ordem: 1, tipoSerie: 'valida', cargaKg: null, repeticoes: null, duracaoSegundos: null, observacao: null, ...over,
  }]);

  it.each<[string, Partial<EntradaDasLinhas>, string, string]>([
    ['só reps', { tipo: 'reps_only', historico: soExibicao({ repeticoes: 12 }), series: [serie(1, { cargaKg: null, repeticoes: 15 })] }, '12 reps', '15 reps'],
    ['tempo', { tipo: 'hold', historico: soExibicao({ duracaoSegundos: 30 }), series: [serie(1, { cargaKg: null, repeticoes: null, duracaoSegundos: 45 })] }, '30s', '45s'],
    ['carga opcional, reps', { tipo: 'reps_only', cargaOpcional: true, historico: soExibicao({ repeticoes: 12 }), series: [serie(1, { cargaKg: 2.5, repeticoes: 12 })] }, '12 reps · sem carga', '2,5 kg × 12'],
    ['carga opcional, tempo', { tipo: 'hold', cargaOpcional: true, historico: soExibicao({ duracaoSegundos: 30, cargaKg: 8 }), series: [serie(1, { cargaKg: null, repeticoes: null, duracaoSegundos: 30 })] }, '30s · 8 kg', '30s · sem carga'],
    // O histórico não traz cardio: não há "última vez".
    ['cardio', { tipo: 'cardio', historico: [], series: [serie(1, { cargaKg: null, repeticoes: null, duracaoSegundos: 600, distanciaMetros: 2000 })] }, '', '10:00 min · 2000m'],
  ])('%s', (_nome, over, anterior, hoje) => {
    const [feita] = montar(over);
    expect(feita.anterior ?? '').toBe(anterior);
    expect(feita.hoje).toBe(hoje);
    expect(feita.detalhe?.recorde).toBe(false);
  });
});
