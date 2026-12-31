import { describe, expect, it } from 'vitest';

import type { RelatorioDoCiclo } from '../../domain/plano/relatorioDoCiclo';

import { copiaDoRelatorioDoCiclo } from './copiaDoRelatorioDoCiclo';

const aderencia = { feitos: 7, previstos: 8, cumpridos: 6, percentual: 75 };
const relatorio = (over: Partial<RelatorioDoCiclo> = {}): RelatorioDoCiclo => ({
  nome: 'Ciclo de verão', estado: 'em-andamento', inicio: '2026-12-07', fim: '2027-01-10', ate: '2026-12-31',
  semanasDecorridas: 4, totalSemanas: 5, aderencia,
  semanas: [{ numero: 1, blocoId: 'b1', parcial: false, ...aderencia }],
  blocos: [{ id: 'b1', nome: ' Acumulação ', objetivo: 'hipertrofia', semanaInicial: 1, semanaFinal: null, series: 120, futuro: false, ...aderencia }],
  totalSeries: 120, volume: [{ grupo: 'Peito', series: 40 }],
  cargas: [{ exercicioId: 'e1', nome: 'Supino reto', primeiraKg: 60, melhorKg: 67.5, sessoes: 6 }],
  medidas: [{ chave: 'peso', inicial: { valor: 80.2, data: '2026-12-06' }, final: null }],
  fotos: [],
  ...over,
} as RelatorioDoCiclo);

describe('copiaDoRelatorioDoCiclo', () => {
  it('leva aderência, volume, cargas e medidas; deixa no aparelho fotos, ids locais e o nome do plano', () => {
    const copia = copiaDoRelatorioDoCiclo(relatorio(), 'plano-1', 3);
    expect(copia).toEqual({
      planoId: 'plano-1', versao: 3, estado: 'em-andamento', inicio: '2026-12-07', fim: '2027-01-10', ate: '2026-12-31',
      semanasDecorridas: 4, totalSemanas: 5, aderencia,
      semanas: [{ numero: 1, parcial: false, ...aderencia }],
      blocos: [{ nome: 'Acumulação', objetivo: 'hipertrofia', semanaInicial: 1, semanaFinal: null, series: 120, futuro: false, ...aderencia }],
      totalSeries: 120, volume: [{ grupo: 'Peito', series: 40 }],
      cargas: [{ nome: 'Supino reto', primeiraKg: 60, melhorKg: 67.5, sessoes: 6 }],
      medidas: [{ chave: 'peso', inicial: { valor: 80.2, data: '2026-12-06' }, final: null }],
    });
    expect(JSON.stringify(copia)).not.toMatch(/fotos|blocoId|exercicioId|Ciclo de verão/);
  });

  it('ajusta ao que o servidor aceita: nome longo ou com emoji cortado, carga digitada errada, medida absurda', () => {
    const copia = copiaDoRelatorioDoCiclo(relatorio({
      cargas: [{ exercicioId: 'e1', nome: `${'a'.repeat(300)}\uD83D`, primeiraKg: 25_000, melhorKg: 25_000, sessoes: 2 }],
      blocos: [{ ...relatorio().blocos[0], nome: '\u0000' }],
      medidas: [{ chave: 'peso', inicial: { valor: 80_200, data: '2026-12-06' }, final: { valor: 79, data: '2026-12-30' } }],
    }), 'plano-1', 1);
    expect(copia?.cargas[0]).toEqual({ nome: 'a'.repeat(255), primeiraKg: 9999, melhorKg: 9999, sessoes: 2 });
    expect(copia?.blocos[0].nome).toBe('Bloco 1');
    expect(copia?.medidas[0]).toEqual({ chave: 'peso', inicial: null, final: { valor: 79, data: '2026-12-30' } });
  });

  it('ciclo muito longo manda só as semanas mais recentes', () => {
    const semanas = Array.from({ length: 600 }, (_, i) => ({ ...relatorio().semanas[0], numero: i + 1 }));
    const copia = copiaDoRelatorioDoCiclo(relatorio({ semanas, semanasDecorridas: 600, totalSemanas: null }), 'plano-1', 1);
    expect(copia?.semanas).toHaveLength(520);
    expect(copia?.semanas[0].numero).toBe(81);
  });

  it('não envia nada quando o relatório não cabe: início antes de 2000 ou ciclo com mais de 20 anos', () => {
    expect(copiaDoRelatorioDoCiclo(relatorio({ inicio: '1999-12-31' }), 'plano-1', 1)).toBeNull();
    expect(copiaDoRelatorioDoCiclo(relatorio({ semanasDecorridas: 1041 }), 'plano-1', 1)).toBeNull();
  });
});
