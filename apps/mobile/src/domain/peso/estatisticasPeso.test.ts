import { describe, expect, it } from 'vitest';

import type { RegistroPesoPrimitives } from './entities/RegistroPeso';
import {
  chaveDiaLocal, filtrarPeriodo, mediaMensal, mediaMovel7Dias, mediaSemanal, somarDias,   type ValorDia,
valoresPorDia, variacaoPeriodo,
} from './estatisticasPeso';

let seq = 0;
/** Registro numa data/hora LOCAL — o teste vale em qualquer fuso da máquina. */
function registro(ano: number, mes: number, dia: number, pesoKg: number, hora = 8): RegistroPesoPrimitives {
  seq += 1;
  return { id: `p${seq}`, pesoKg, dataRegistro: new Date(ano, mes - 1, dia, hora).toISOString(), observacao: null };
}
const v = (dia: string, pesoKg: number): ValorDia => ({ dia, pesoKg });

describe('valoresPorDia', () => {
  it('junta as pesagens do mesmo dia local pela média e ordena por data', () => {
    const valores = valoresPorDia([
      registro(2026, 5, 3, 81, 22), registro(2026, 5, 2, 80), registro(2026, 5, 3, 80, 7),
    ]);
    expect(valores).toEqual([v('2026-05-02', 80), v('2026-05-03', 80.5)]);
  });

  it('pesagem tarde da noite fica no dia local, não no dia seguinte do UTC', () => {
    expect(valoresPorDia([registro(2026, 5, 3, 80, 23)])[0].dia).toBe('2026-05-03');
  });

  it('lista vazia não inventa valor', () => {
    expect(valoresPorDia([])).toEqual([]);
  });
});

describe('somarDias', () => {
  it('atravessa mês e ano', () => {
    expect(somarDias('2026-03-01', -1)).toBe('2026-02-28');
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(chaveDiaLocal(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('mediaMovel7Dias', () => {
  const valores = [v('2026-05-01', 80), v('2026-05-03', 82), v('2026-05-07', 84), v('2026-05-08', 90)];

  it('usa só os dias com dado dentro dos 7 dias de calendário', () => {
    // janela 01..07: 80, 82, 84 — dia sem pesagem não conta como zero
    expect(mediaMovel7Dias(valores, '2026-05-07')).toBe(82);
    // janela 02..08: 82, 84, 90 — o dia 01 saiu
    expect(mediaMovel7Dias(valores, '2026-05-08')).toBeCloseTo(85.333, 2);
  });

  it('não existe com menos de 3 dias com dado na janela', () => {
    expect(mediaMovel7Dias(valores, '2026-05-03')).toBeNull();
    expect(mediaMovel7Dias([], '2026-05-03')).toBeNull();
  });
});

describe('filtrarPeriodo', () => {
  const valores = [v('2026-04-01', 79), v('2026-05-02', 80), v('2026-05-08', 81)];
  const hoje = new Date(2026, 4, 8, 15);

  it('inclui hoje e os N-1 dias anteriores', () => {
    expect(filtrarPeriodo(valores, 7, hoje)).toEqual([v('2026-05-02', 80), v('2026-05-08', 81)]);
    expect(filtrarPeriodo([v('2026-05-01', 80)], 7, hoje)).toEqual([]);
  });

  it('"tudo" devolve desde o primeiro registro', () => {
    expect(filtrarPeriodo(valores, 'tudo', hoje)).toEqual(valores);
  });
});

describe('médias semanal e mensal', () => {
  // 2026-05-08 é sexta: a semana corrente vai de segunda 04 a domingo 10.
  const hoje = new Date(2026, 4, 8, 15);

  it('semanal: segunda a domingo, contra a semana anterior', () => {
    const valores = [v('2026-04-27', 82), v('2026-05-03', 84), v('2026-05-04', 80), v('2026-05-08', 81)];
    const semana = mediaSemanal(valores, hoje);
    expect(semana.media).toBe(80.5);
    expect(semana.variacaoKg).toBe(-2.5);
  });

  it('semanal: domingo pertence à semana que começou na segunda anterior', () => {
    const domingo = new Date(2026, 4, 10, 9);
    expect(mediaSemanal([v('2026-05-04', 80), v('2026-05-11', 99)], domingo).media).toBe(80);
  });

  it('sem dado no período anterior não há variação; sem dado no corrente não há média', () => {
    expect(mediaSemanal([v('2026-05-05', 80)], hoje)).toEqual({ media: 80, variacaoKg: null });
    expect(mediaSemanal([v('2026-04-28', 80)], hoje)).toEqual({ media: null, variacaoKg: null });
  });

  it('mensal: mês de calendário, contra o mês anterior, virando o ano', () => {
    const valores = [v('2025-12-10', 84), v('2025-12-31', 82), v('2026-01-01', 80), v('2026-01-20', 81), v('2026-02-01', 70)];
    const mes = mediaMensal(valores, new Date(2026, 0, 20));
    expect(mes.media).toBe(80.5);
    expect(mes.variacaoKg).toBe(-2.5);
  });
});

describe('variacaoPeriodo', () => {
  it('com um só dia no período não há variação', () => {
    expect(variacaoPeriodo([v('2026-05-01', 80)], [v('2026-05-01', 80)])).toBeNull();
    expect(variacaoPeriodo([], [])).toBeNull();
  });

  it('sem média móvel nas pontas usa o primeiro e o último valor do dia', () => {
    const valores = [v('2026-05-01', 80), v('2026-05-20', 78)];
    expect(variacaoPeriodo(valores, valores)).toEqual({ kg: -2, percentual: -2.5 });
  });

  it('usa a média móvel das pontas, contando dias anteriores ao período', () => {
    const todos = [
      v('2026-04-28', 82), v('2026-04-29', 82), v('2026-05-01', 79),
      v('2026-05-18', 78), v('2026-05-19', 78), v('2026-05-20', 81),
    ];
    const noPeriodo = todos.slice(2);
    // ponta inicial: (82+82+79)/3 = 81; ponta final: (78+78+81)/3 = 79
    const variacao = variacaoPeriodo(noPeriodo, todos);
    expect(variacao?.kg).toBeCloseTo(-2, 5);
    expect(variacao?.percentual).toBeCloseTo(-2.469, 2);
  });
});
