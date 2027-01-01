import { describe, expect, it } from 'vitest';

import type { ExercicioEvolucao } from '../dashboard/repositories/DashboardRepository';
import type { FotoDeProgresso, Pose } from '../fotos/fotosDeProgresso';

import type { BlocoPlano, Plano } from './entities/Plano';
import type { PlanoSemanal } from './repositories/PlanoSemanalRepository';
import { type EntradaDoRelatorio, relatorioDoCiclo } from './relatorioDoCiclo';

const semana = (dias: Partial<PlanoSemanal>): PlanoSemanal => ({ seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null, ...dias });
const bloco = (id: string, ordem: number, semanas: number | null): BlocoPlano => ({ id, nome: `Bloco ${id}`, ordem, objetivo: 'hipertrofia', semanas, regra: 'dupla' });
/** Instante local de um dia de novembro de 2026 (dia 2 é segunda-feira). */
const nov = (dia: number, hora = 18) => new Date(2026, 10, dia, hora);
const iso = (dia: number, hora = 18) => nov(dia, hora).toISOString();

const PLANO: Plano = { id: 'p', nome: 'Hipertrofia de fim de ano', dataInicio: '2026-11-02', blocoAplicadoId: 'a', blocos: [bloco('b', 1, 1), bloco('a', 0, 2)] };
const SEMANAS = { a: semana({ seg: 't1', qua: 't2', sex: 't1' }), b: semana({ seg: 't1', qui: 't2' }) };

const exercicio = (id: string, grupo: string, sessoes: [dia: number, cargas: number[], hora?: number][]): ExercicioEvolucao => ({
  exercicioId: id, exercicioNome: `Exercício ${id}`, groupMuscle: grupo,
  sessoes: sessoes.map(([dia, cargas, hora]) => ({
    sessaoId: `s-${dia}-${hora ?? 18}`, dataHoraInicio: iso(dia, hora), melhorOrm: 0, series: cargas.map((cargaKg) => ({ cargaKg, repeticoes: 8 })),
  })),
});

const entrada = (parte: Partial<EntradaDoRelatorio> = {}): EntradaDoRelatorio => ({
  plano: PLANO, semanas: SEMANAS, sessoes: [], exercicios: [], pesos: [], medidas: [], perfil: null, fotos: [], hoje: nov(30), ...parte,
});

describe('relatorioDoCiclo: período e estado', () => {
  it('sem data de início ou sem blocos não há relatório', () => {
    expect(relatorioDoCiclo(entrada({ plano: { ...PLANO, dataInicio: null } }))).toBeNull();
    expect(relatorioDoCiclo(entrada({ plano: { ...PLANO, dataInicio: 'ontem' } }))).toBeNull();
    expect(relatorioDoCiclo(entrada({ plano: { ...PLANO, blocos: [] } }))).toBeNull();
  });

  it('ciclo encerrado fecha no último dia previsto', () => {
    const r = relatorioDoCiclo(entrada())!;
    expect(r).toMatchObject({ nome: 'Hipertrofia de fim de ano', estado: 'encerrado', inicio: '2026-11-02', fim: '2026-11-22', ate: '2026-11-22', semanasDecorridas: 3, totalSemanas: 3 });
    expect(r.blocos.map((b) => [b.id, b.semanaInicial, b.semanaFinal, b.futuro])).toEqual([['a', 1, 2, false], ['b', 3, 3, false]]);
  });

  it('no último dia ainda está em andamento; no dia seguinte, encerrado', () => {
    expect(relatorioDoCiclo(entrada({ hoje: nov(22, 23) }))!.estado).toBe('em-andamento');
    expect(relatorioDoCiclo(entrada({ hoje: nov(23, 0) }))!.estado).toBe('encerrado');
  });

  it('antes do início não conta nada', () => {
    const r = relatorioDoCiclo(entrada({
      hoje: nov(1), exercicios: [exercicio('x', 'peito', [[1, [50]]])], pesos: [{ dataRegistro: iso(1), pesoKg: 80 }],
      fotos: [{ data: '2026-11-01', pose: 'frente', uri: 'a' }, { data: '2026-10-25', pose: 'frente', uri: 'b' }],
    }))!;
    expect(r).toMatchObject({ estado: 'nao-iniciado', semanasDecorridas: 0, ate: '2026-11-02', totalSeries: 0 });
    expect([r.semanas, r.volume, r.cargas, r.medidas, r.fotos]).toEqual([[], [], [], [], []]);
    expect(r.blocos.every((b) => b.futuro)).toBe(true);
  });

  it('plano com bloco sem fim nunca encerra e ignora os blocos depois dele', () => {
    const plano = { ...PLANO, blocos: [bloco('a', 0, 1), bloco('livre', 1, null), bloco('nunca', 2, 4)] };
    const r = relatorioDoCiclo(entrada({ plano, semanas: { ...SEMANAS, livre: semana({ ter: 't1' }) }, hoje: new Date(2027, 1, 1, 9) }))!;
    expect(r).toMatchObject({ estado: 'em-andamento', fim: null, totalSemanas: null, ate: '2027-02-01', semanasDecorridas: 14 });
    expect(r.blocos.map((b) => [b.id, b.semanaInicial, b.semanaFinal])).toEqual([['a', 1, 1], ['livre', 2, null]]);
    expect(r.semanas.at(-1)).toMatchObject({ numero: 14, blocoId: 'livre', parcial: true });
  });
});

describe('relatorioDoCiclo: aderência', () => {
  const exercicios = [
    exercicio('supino', 'peito', [[2, [50, 50]], [4, [52.5]], [9, [55, 55, 55]], [16, [40]]]),
    // Dois treinos no mesmo dia contam um dia; treino fora do previsto (terça) também conta.
    exercicio('remada', 'costas', [[2, [40], 7], [10, [45]]]),
    // Fora do ciclo: véspera e depois do fim.
    exercicio('agachamento', 'pernas', [[1, [100]], [23, [100]]]),
  ];

  it('conta dias treinados contra os dias previstos, por semana e por bloco', () => {
    const r = relatorioDoCiclo(entrada({ exercicios }))!;
    expect(r.semanas).toEqual([
      { numero: 1, blocoId: 'a', parcial: false, feitos: 2, previstos: 3, cumpridos: 2, percentual: 67 },
      { numero: 2, blocoId: 'a', parcial: false, feitos: 2, previstos: 3, cumpridos: 2, percentual: 67 },
      { numero: 3, blocoId: 'b', parcial: false, feitos: 1, previstos: 2, cumpridos: 1, percentual: 50 },
    ]);
    expect(r.aderencia).toEqual({ feitos: 5, previstos: 8, cumpridos: 5, percentual: 63 });
    expect(r.blocos.map((b) => [b.id, b.feitos, b.previstos, b.percentual, b.series])).toEqual([['a', 4, 6, 67, 8], ['b', 1, 2, 50, 1]]);
  });

  it('semana em curso só cobra os dias previstos até hoje', () => {
    // Quinta da semana 2: previstos seg e qua; sexta ainda não chegou.
    const r = relatorioDoCiclo(entrada({ exercicios, hoje: nov(12) }))!;
    expect(r.semanas[1]).toEqual({ numero: 2, blocoId: 'a', parcial: true, feitos: 2, previstos: 2, cumpridos: 2, percentual: 100 });
    expect(r.blocos[1]).toMatchObject({ id: 'b', futuro: true, feitos: 0, previstos: 0, percentual: null });
    expect(r.ate).toBe('2026-11-12');
  });

  it('treinar mais do que o previsto não passa de 100%, e sem previsto não há percentual', () => {
    const todoDia = exercicio('x', 'peito', [[2, [10]], [3, [10]], [4, [10]], [5, [10]], [6, [10]]]);
    expect(relatorioDoCiclo(entrada({ exercicios: [todoDia] }))!.semanas[0]).toMatchObject({ feitos: 5, previstos: 3, cumpridos: 3, percentual: 100 });
    const semModelo = relatorioDoCiclo(entrada({ exercicios: [todoDia], semanas: {} }))!;
    expect(semModelo.semanas[0]).toMatchObject({ feitos: 5, previstos: 0, percentual: null });
    expect(semModelo.aderencia.percentual).toBeNull();
  });

  it('treinar a mais numa semana não compensa a falta em outra', () => {
    // Semana 1: 5 dias para 3 previstos. Semana 2: 1 dia para 3 previstos.
    const r = relatorioDoCiclo(entrada({ exercicios: [exercicio('x', 'peito', [[2, [10]], [3, [10]], [4, [10]], [5, [10]], [6, [10]], [9, [10]]])], hoje: nov(15) }))!;
    expect(r.aderencia).toEqual({ feitos: 6, previstos: 6, cumpridos: 4, percentual: 67 });
    expect(r.blocos[0]).toMatchObject({ feitos: 6, previstos: 6, cumpridos: 4, percentual: 67 });
  });

  it('sessão finalizada sem carga registrada (cardio, isometria) conta como dia treinado, sem volume', () => {
    const r = relatorioDoCiclo(entrada({ sessoes: [{ dataHoraInicio: iso(2) }, { dataHoraInicio: iso(4) }, { dataHoraInicio: iso(1) }, { dataHoraInicio: 'ilegível' }] }))!;
    expect(r.semanas[0]).toMatchObject({ feitos: 2, previstos: 3, cumpridos: 2 });
    expect([r.totalSeries, r.volume, r.cargas]).toEqual([0, [], []]);
  });

  it('a semana do plano começa no dia da data de início, não na segunda', () => {
    // Início numa quarta (4/11): a semana 1 vai de quarta a terça.
    const r = relatorioDoCiclo(entrada({ plano: { ...PLANO, dataInicio: '2026-11-04' }, exercicios: [exercicio('x', 'peito', [[9, [10]], [11, [10]]])] }))!;
    expect(r.semanas[0]).toMatchObject({ feitos: 1, previstos: 3 });
    expect(r.semanas[1]).toMatchObject({ feitos: 1, previstos: 3 });
    expect(r.fim).toBe('2026-11-24');
  });

  it('ignora sessão com data ilegível ou sem séries', () => {
    const ruim: ExercicioEvolucao = {
      exercicioId: 'r', exercicioNome: 'Ruim', groupMuscle: 'peito',
      sessoes: [{ sessaoId: 'a', dataHoraInicio: 'não é data', melhorOrm: 0, series: [{ cargaKg: 10, repeticoes: 5 }] }, { sessaoId: 'b', dataHoraInicio: iso(3), melhorOrm: 0, series: [] }],
    };
    const r = relatorioDoCiclo(entrada({ exercicios: [ruim] }))!;
    expect(r.aderencia.feitos).toBe(0);
    expect(r.cargas).toEqual([]);
  });
});

describe('relatorioDoCiclo: volume e cargas', () => {
  const exercicios = [
    exercicio('supino', 'peito', [[9, [55, 60, 55]], [2, [50, 47.5]], [4, [52.5]], [1, [90]]]),
    exercicio('crucifixo', 'peito', [[2, [12]]]),
    exercicio('remada', 'costas', [[3, [40, 40]], [10, [35, 35]]]),
  ];

  it('soma séries válidas por grupo, do maior para o menor', () => {
    const r = relatorioDoCiclo(entrada({ exercicios }))!;
    expect(r.volume).toEqual([{ grupo: 'peito', series: 7 }, { grupo: 'costas', series: 4 }]);
    expect(r.totalSeries).toBe(11);
  });

  it('exercício com mais de um grupo conta para cada um, sem inflar o total', () => {
    const r = relatorioDoCiclo(entrada({ exercicios: [
      exercicio('agachamento', 'Quadriceps, Gluteos', [[2, [100, 100, 100]]]),
      exercicio('extensora', ' Quadriceps ', [[2, [40, 40]]]),
      exercicio('sem-grupo', '', [[2, [10]]]),
    ] }))!;
    expect(r.volume).toEqual([{ grupo: 'Quadriceps', series: 5 }, { grupo: 'Gluteos', series: 3 }]);
    expect(r.totalSeries).toBe(6);
  });

  it('compara a maior carga da primeira sessão com a maior do ciclo, mesmo fora de ordem', () => {
    const r = relatorioDoCiclo(entrada({ exercicios }))!;
    expect(r.cargas).toEqual([
      { exercicioId: 'supino', nome: 'Exercício supino', primeiraKg: 50, melhorKg: 60, sessoes: 3 },
      { exercicioId: 'remada', nome: 'Exercício remada', primeiraKg: 40, melhorKg: 40, sessoes: 2 },
      { exercicioId: 'crucifixo', nome: 'Exercício crucifixo', primeiraKg: 12, melhorKg: 12, sessoes: 1 },
    ]);
  });

  it('no mesmo dia, a primeira sessão é a que começou antes', () => {
    const r = relatorioDoCiclo(entrada({ exercicios: [exercicio('x', 'peito', [[2, [30], 20], [2, [20], 7]])] }))!;
    expect(r.cargas[0]).toMatchObject({ primeiraKg: 20, melhorKg: 30, sessoes: 2 });
  });
});

describe('relatorioDoCiclo: corpo e fotos', () => {
  const peso = (dia: number, pesoKg: number, mes = 10) => ({ dataRegistro: new Date(2026, mes, dia, 8).toISOString(), pesoKg });
  const foto = (data: string, pose: Pose): FotoDeProgresso => ({ data, pose, uri: `file:///${data}_${pose}.jpg` });

  it('usa a medição mais próxima do início e do fim, dentro de 14 dias', () => {
    const r = relatorioDoCiclo(entrada({ pesos: [peso(15, 85, 9), peso(30, 82, 9), peso(10, 81), peso(20, 80), peso(29, 79.5)] }))!;
    // 30/10 está a 3 dias do início; 20/11 a 2 dias do fim (29/11 está a 7).
    expect(r.medidas).toEqual([{ chave: 'peso', inicial: { valor: 82, data: '2026-10-30' }, final: { valor: 80, data: '2026-11-20' } }]);
  });

  it('fora da tolerância o campo fica vazio; sem nenhuma, a medida some', () => {
    const soInicial = relatorioDoCiclo(entrada({ pesos: [peso(3, 82)] }))!;
    expect(soInicial.medidas).toEqual([{ chave: 'peso', inicial: { valor: 82, data: '2026-11-03' }, final: null }]);
    const soFinal = relatorioDoCiclo(entrada({ pesos: [peso(21, 80)] }))!;
    expect(soFinal.medidas).toEqual([{ chave: 'peso', inicial: null, final: { valor: 80, data: '2026-11-21' } }]);
    expect(relatorioDoCiclo(entrada({ pesos: [peso(1, 90, 8), peso(31, 70, 11)] }))!.medidas).toEqual([]);
  });

  it('a mesma medição nunca é inicial e final ao mesmo tempo', () => {
    // Ciclo de uma semana: a única pesagem fica perto do início e do fim.
    const curto = { ...PLANO, blocos: [bloco('a', 0, 1)] };
    const r = relatorioDoCiclo(entrada({ plano: curto, pesos: [peso(5, 80)], hoje: nov(20) }))!;
    expect(r.medidas).toEqual([{ chave: 'peso', inicial: { valor: 80, data: '2026-11-05' }, final: null }]);
  });

  it('se a medição mais perto do início não deixa final, vale a anterior que deixa', () => {
    // Início 2/11, hoje 7/11: a pesagem de hoje está mais perto do início do que a de 23/10, mas é a final.
    const r = relatorioDoCiclo(entrada({ hoje: nov(7), pesos: [peso(23, 83, 9), peso(7, 80)] }))!;
    expect(r.medidas).toEqual([{ chave: 'peso', inicial: { valor: 83, data: '2026-10-23' }, final: { valor: 80, data: '2026-11-07' } }]);
  });

  it('duas pesagens no mesmo dia: a primeira vale no início e a última no fim', () => {
    const as = (dia: number, hora: number, pesoKg: number) => ({ dataRegistro: nov(dia, hora).toISOString(), pesoKg });
    const r = relatorioDoCiclo(entrada({ hoje: nov(12), pesos: [as(2, 20, 82.6), as(2, 7, 82), as(12, 7, 81.5), as(12, 20, 80)] }))!;
    expect(r.medidas[0]).toMatchObject({ inicial: { valor: 82 }, final: { valor: 80 } });
  });

  it('gordura compara o mesmo protocolo: 3 dobras no início e 7 no fim usam as 3 nos dois', () => {
    const tres = { 'dobra.peito': 20, 'dobra.abdomen': 30, 'dobra.coxa': 25 };
    const sete = { ...tres, 'dobra.axilar_media': 22, 'dobra.triceps': 18, 'dobra.subescapular': 24, 'dobra.supra_iliaca': 28 };
    const medida = (dia: number, valores: Record<string, number>) => ({ dataRegistro: nov(dia, 8).toISOString(), valores });
    const perfil = { sexo: 'masculino' as const, nascimento: '1990-05-10' };

    const misto = relatorioDoCiclo(entrada({ medidas: [medida(2, tres), medida(21, sete)], perfil }))!.medidas.find((m) => m.chave === 'gordura')!;
    // As três dobras em comum não mudaram: o percentual também não.
    expect(misto.final!.valor).toBe(misto.inicial!.valor);

    const soSete = relatorioDoCiclo(entrada({ medidas: [medida(2, sete), medida(21, { ...sete, 'dobra.triceps': 12 })], perfil }))!.medidas.find((m) => m.chave === 'gordura')!;
    // Com 7 dobras nas duas pontas vale o protocolo de 7: a dobra do tríceps, fora das 3, muda o resultado.
    expect(soSete.final!.valor).toBeLessThan(soSete.inicial!.valor);
  });

  it('em andamento, a final é a mais recente perto de hoje', () => {
    const r = relatorioDoCiclo(entrada({ hoje: nov(12), pesos: [peso(2, 82), peso(8, 81.2), peso(11, 81)] }))!;
    expect(r.medidas[0]).toMatchObject({ inicial: { valor: 82 }, final: { valor: 81, data: '2026-11-11' } });
  });

  it('no empate de distância vale a medição de dentro do ciclo', () => {
    const r = relatorioDoCiclo(entrada({ pesos: [peso(31, 83, 9), peso(4, 82), peso(20, 80), peso(24, 79)] }))!;
    expect(r.medidas[0]).toMatchObject({ inicial: { data: '2026-11-04' }, final: { data: '2026-11-20' } });
  });

  it('cada circunferência tem a sua avaliação, e a gordura sai das dobras com o perfil', () => {
    const medida = (dia: number, valores: Record<string, number>) => ({ dataRegistro: nov(dia, 8).toISOString(), valores });
    const medidas = [
      medida(2, { 'circ.cintura': 90, 'dobra.peito': 20, 'dobra.abdomen': 30, 'dobra.coxa': 25 }),
      medida(10, { 'circ.braco_d': 36 }),
      medida(21, { 'circ.cintura': 87, 'dobra.peito': 16, 'dobra.abdomen': 25, 'dobra.coxa': 22 }),
    ];
    const r = relatorioDoCiclo(entrada({ medidas, perfil: { sexo: 'masculino', nascimento: '1990-05-10' } }))!;
    const por = Object.fromEntries(r.medidas.map((m) => [m.chave, m]));
    expect(por['circ.cintura']).toMatchObject({ inicial: { valor: 90 }, final: { valor: 87 } });
    expect(por['circ.braco_d']).toMatchObject({ inicial: { valor: 36, data: '2026-11-10' }, final: null });
    expect(por.gordura.inicial!.valor).toBeGreaterThan(por.gordura.final!.valor);
    expect(r.medidas[0].chave).toBe('gordura');

    const semPerfil = relatorioDoCiclo(entrada({ medidas }))!;
    expect(semPerfil.medidas.some((m) => m.chave === 'gordura')).toBe(false);
  });

  it('fotos: só a pose com foto perto do início e do fim, e registros ilegíveis são ignorados', () => {
    const r = relatorioDoCiclo(entrada({
      fotos: [foto('2026-11-01', 'frente'), foto('2026-11-22', 'frente'), foto('2026-11-02', 'costas'), foto('2026-09-01', 'ladoDireito'), foto('2026-11-20', 'ladoDireito'), foto('data', 'frente')],
      pesos: [{ dataRegistro: 'ilegível', pesoKg: 1 }],
    }))!;
    expect(r.fotos.map((f) => [f.pose, f.inicial.data, f.final.data])).toEqual([['frente', '2026-11-01', '2026-11-22']]);
    expect(r.medidas).toEqual([]);
  });
});
