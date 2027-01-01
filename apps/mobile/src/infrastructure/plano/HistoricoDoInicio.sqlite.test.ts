import type { PlanoPrescritoRecebido, RelatorioCicloRecebido, TrechoDoHistorico } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { copiaDoRelatorioDoCiclo } from '../../application/plano/copiaDoRelatorioDoCiclo';
import { PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { GerarRelatorioDoCicloUseCase } from '../../application/plano/use-cases/GerarRelatorioDoCicloUseCase';
import { fecharTrecho, historicoEnviavel } from '../../domain/plano/historicoDoInicio';
import { createTestDatabase } from '../../test/db-setup';
import { rascunhoDoPlano } from '../../ui/prescricoes/planoPrescritoModel';
import { posicaoSugerida, situacaoDoAluno } from '../../ui/prescricoes/posicaoDoAlunoModel';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';
import { SQLitePlanosPrescritosLocais } from './SQLitePlanosPrescritosLocais';
import { SQLitePlanoSyncRepository } from './SQLitePlanoSyncRepository';
import { SQLiteTreinosDoCicloRepository } from './SQLiteTreinosDoCicloRepository';

const PLANO_ID = 'prescrito:aluno:prescrito-1';
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
const TRES_DIAS = ['seg', 'qua', 'sex'];

const bloco = (nome: string, treino: readonly string[] = TRES_DIAS) => ({
  nome, objetivo: 'livre' as const, semanas: 4, regra: 'livre' as const,
  dias: DIAS.map((d) => ({ dia: d, prescricaoId: treino.includes(d) ? `ficha-${d}` : null, nome: treino.includes(d) ? 'Ficha' : null })),
});
const versao = (numero: number, nomes: string[], posicao?: { bloco: number; semana: number }, treino?: string[]): PlanoPrescritoRecebido => ({
  id: 'prescrito-1', vinculoId: 'v', nomePersonal: 'Marina', versao: numero, publicadoEm: '2026-12-29T10:00:00.000Z', nome: 'Ciclo',
  blocos: nomes.map((nome) => bloco(nome, treino)),
  ...(posicao ? { posicaoDoAluno: { ...posicao, desdeVersao: numero } } : {}),
});
const data = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const somar = (iso: string, dias: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
/** Segundas, quartas e sextas de `de` a `ate`. */
const treinosEntre = (de: string, ate: string) => {
  const datas: string[] = [];
  for (let dia = de; dia <= ate; dia = somar(dia, 1)) if ([1, 3, 5].includes(data(dia).getDay())) datas.push(dia);
  return datas;
};
const tudo = (n: number) => ({ feitos: n, previstos: n, cumpridos: n, percentual: 100 });
const PESOS = [['2027-01-04', 80], ['2027-02-07', 78]] as const;

interface Aparelho {
  db: SQLiteDatabaseClient;
  plano: SQLitePlanoRepository;
  locais: SQLitePlanosPrescritosLocais;
  planos: PlanosPrescritos;
  relatorio: GerarRelatorioDoCicloUseCase;
}

let hoje: Date;
let aparelho: Aparelho;
let sessao = 0;

function montar(): Aparelho {
  const db = createTestDatabase();
  let relogio = Date.parse('2026-12-29T10:00:00.000Z');
  const agora = () => new Date(relogio += 1000).toISOString();
  const plano = new SQLitePlanoRepository(db, agora);
  const locais = new SQLitePlanosPrescritosLocais(db, agora);
  const semanal = new SQLitePlanoSemanalRepository(db, () => 'aluno', agora);
  const planos = new PlanosPrescritos(() => 'aluno', () => ({ planosRecebidos: async () => [] }), locais,
    { execute: () => new AplicarBlocoDoDiaUseCase(plano).execute(hoje) }, () => undefined, () => hoje);
  const relatorio = new GerarRelatorioDoCicloUseCase({
    planoRepository: plano, treinosDoCiclo: new SQLiteTreinosDoCicloRepository(db),
    diasConectados: () => semanal.getDiasConectados(), diasComFichaDoBloco: (id) => locais.diasComFicha('aluno', id),
    registroPesoRepository: { list: async () => PESOS.map(([dia, pesoKg]) => ({ toPrimitives: () => ({ dataRegistro: data(dia).toISOString(), pesoKg }) })) as never },
    medidaRepository: { list: async () => [] }, perfil: { ler: async () => null }, fotos: { listar: async () => [] }, now: () => hoje,
  });
  return { db, plano, locais, planos, relatorio };
}

async function treinar(datas: string[], banco: SQLiteDatabaseClient = aparelho.db) {
  for (const dia of datas) {
    await banco.run(
      "INSERT INTO sessao_treinos (id, treino_nome_snapshot, data_hora_inicio, status) VALUES (?, 'Treino', ?, 'finalizada')",
      [`s${sessao += 1}`, data(dia).toISOString()]);
  }
}
async function em(dia: string) {
  hoje = data(dia);
  await new AplicarBlocoDoDiaUseCase(aparelho.plano).execute(hoje);
}
const usar = (p: PlanoPrescritoRecebido) => aparelho.planos.usar(p, '2027-01-04');
const gerar = async (de: Aparelho = aparelho) => (await de.relatorio.execute())!;
const contagem = async (de: Aparelho = aparelho) => (await de.plano.getAtivo())!.dataInicio;
const historico = async (de: Aparelho = aparelho) => (await de.plano.getAtivo())!.trechosAnteriores;
const linhas = (r: Awaited<ReturnType<typeof gerar>>) => r.blocos.map((b) =>
  [b.anterior ? `antes ${b.nome}` : b.nome, b.semanaInicial, b.semanaFinal, b.cumpridos, b.previstos]);
const peso = (r: Awaited<ReturnType<typeof gerar>>) => r.medidas.find((m) => m.chave === 'peso')!.inicial;

beforeEach(() => { aparelho = montar(); });

/** Começou em 04/01 (A, B, C de 4 semanas) e chegou a `dia` sem faltar. */
async function aDesde(dia: string, ate = dia) {
  hoje = data('2027-01-04');
  await usar(versao(1, ['A', 'B', 'C']));
  await treinar(treinosEntre('2027-01-04', ate));
  await em(dia);
}

describe('os dois casos da revisão: 15 de 15 antes da mudança', () => {
  it('tirar o bloco A já feito não perde as quatro primeiras semanas nem o peso inicial', async () => {
    await aDesde('2027-02-07');
    const antes = await gerar();
    expect(antes.aderencia).toEqual(tudo(15));

    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    const depois = await gerar();
    expect(await contagem()).toBe('2027-02-01');
    expect(depois).toMatchObject({ inicio: '2027-01-04', semanasDecorridas: 5, totalSemanas: 12, fim: '2027-03-28' });
    expect(depois.aderencia).toEqual(tudo(15));
    expect(depois.semanas).toEqual(antes.semanas.map((s) => ({ ...s, blocoId: expect.any(String) })));
    expect(peso(depois)).toEqual({ valor: 80, data: '2027-01-04' });
    // O domingo em que a mudança veio já é do trecho novo, sem treino previsto nele.
    expect(linhas(depois)).toEqual([['B', 5, 8, 0, 0], ['C', 9, 12, 0, 0], ['antes A', 1, 4, 12, 12], ['antes B', 5, 5, 3, 3]]);

    await treinar(treinosEntre('2027-02-08', '2027-02-14'));
    await em('2027-02-14');
    expect((await gerar()).aderencia).toEqual(tudo(18));
  });

  it('reordenar e adiantar o aluno não cria semanas antes de ele começar', async () => {
    await aDesde('2027-02-07');
    await usar(versao(2, ['C', 'A', 'B'], { bloco: 2, semana: 1 }));
    expect(await contagem()).toBe('2026-12-07');
    const depois = await gerar();
    expect(depois).toMatchObject({ inicio: '2027-01-04', semanasDecorridas: 5 });
    expect(depois.aderencia).toEqual(tudo(15));
    expect(peso(depois)).toEqual({ valor: 80, data: '2027-01-04' });

    await treinar(treinosEntre('2027-02-08', '2027-02-14'));
    await em('2027-02-14');
    expect((await gerar()).aderencia).toEqual(tudo(18));
  });
});

describe('quando a mudança acontece', () => {
  it.each([['no primeiro dia da semana', '2027-02-08'], ['no meio da semana', '2027-02-10']])('%s, o que já foi vivido conta igual', async (_, dia) => {
    await aDesde(dia);
    const antes = await gerar();
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    const depois = await gerar();
    expect(depois.aderencia).toEqual(antes.aderencia);
    expect(depois.semanas.map((s) => [s.numero, s.cumpridos, s.previstos, s.parcial]))
      .toEqual(antes.semanas.map((s) => [s.numero, s.cumpridos, s.previstos, s.parcial]));
    expect(depois.inicio).toBe('2027-01-04');
  });

  it('duas mudanças seguidas acrescentam trechos sem mexer no começo', async () => {
    await aDesde('2027-02-07', '2027-02-24');
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    await em('2027-02-24');
    await usar(versao(3, ['C', 'B'], { bloco: 0, semana: 1 }));
    expect((await historico())!.map((t) => [t.de, t.ate, t.inicio])).toEqual([
      ['2027-01-04', '2027-02-06', '2027-01-04'], ['2027-02-07', '2027-02-23', '2027-02-01'],
    ]);
    const relatorio = await gerar();
    expect(relatorio.inicio).toBe('2027-01-04');
    expect(relatorio.aderencia).toEqual(tudo(23));
  });

  it('o passado conta com os dias dos blocos antigos, não com os da versão nova', async () => {
    await aDesde('2027-02-07');
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }, ['seg']));
    // Só o que foi vivido no trecho é guardado: C não tinha começado.
    expect((await historico())![0].blocos.map((b) => b.dias)).toEqual([TRES_DIAS, TRES_DIAS]);
    expect((await gerar()).aderencia).toEqual(tudo(15));
  });

  it('treino de um trecho antigo que chega depois, de outro aparelho, ainda conta', async () => {
    hoje = data('2027-01-04');
    await usar(versao(1, ['A', 'B', 'C']));
    await treinar(treinosEntre('2027-01-08', '2027-02-07'));
    await em('2027-02-07');
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    expect((await gerar()).aderencia).toMatchObject({ cumpridos: 13, previstos: 15 });
    await treinar(['2027-01-04', '2027-01-06']);
    expect((await gerar()).aderencia).toEqual(tudo(15));
  });

  it('mudança no próprio dia em que começou guarda esse dia como começo', async () => {
    hoje = data('2027-01-04');
    await usar(versao(1, ['A', 'B']));
    await usar(versao(2, ['A', 'B'], { bloco: 1, semana: 1 }));
    expect(await contagem()).toBe('2026-12-07');
    expect(await historico()).toMatchObject([{ de: '2027-01-04', ate: '2027-01-03' }]);
    expect(await gerar()).toMatchObject({ inicio: '2027-01-04', semanasDecorridas: 1 });
  });

  it('plano que nunca mudou de posição não guarda histórico nem envia o campo', async () => {
    await aDesde('2027-02-07');
    await usar(versao(2, ['A', 'B', 'C']));
    expect(await historico()).toBeUndefined();
    const enviado = await new SQLitePlanoSyncRepository(aparelho.db, undefined, () => 'aluno').getDirty();
    expect(enviado.planos.every((p) => !('historicoDoInicio' in p))).toBe(true);
  });
});

describe('conta: segundo aparelho e reinstalação', () => {
  const enviar = () => new SQLitePlanoSyncRepository(aparelho.db, undefined, () => 'aluno').getDirty();

  it('o histórico viaja com o plano e o relatório sai igual', async () => {
    await aDesde('2027-02-07');
    const nova = versao(2, ['B', 'C'], { bloco: 0, semana: 1 });
    await usar(nova);
    const original = await gerar();
    const enviado = await enviar();
    const outro = montar();
    await new SQLitePlanoSyncRepository(outro.db).applyServerRows(JSON.parse(JSON.stringify(enviado.planos)), enviado.planoBlocos);
    await treinar(treinosEntre('2027-01-04', '2027-02-07'), outro.db);
    await outro.planos.carregarFichas(nova);
    expect(await historico(outro)).toEqual(await historico());
    const relatorio = await gerar(outro);
    expect(relatorio.inicio).toBe('2027-01-04');
    expect(relatorio.aderencia).toEqual(original.aderencia);
  });

  it('linha da conta sem o campo mantém o histórico do aparelho; lista vazia o apaga', async () => {
    await aDesde('2027-02-07');
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    const { planos: enviados } = await enviar();
    const { historicoDoInicio, ...semCampo } = enviados.find((p) => p.id === PLANO_ID)!;
    const sync = new SQLitePlanoSyncRepository(aparelho.db);
    await sync.applyServerRows([{ ...semCampo, updatedAt: '2027-03-01T00:00:00.000Z' }], []);
    expect(await historico()).toEqual(historicoDoInicio);
    await sync.applyServerRows([{ ...semCampo, updatedAt: '2027-03-02T00:00:00.000Z', historicoDoInicio: [] }], []);
    expect(await historico()).toBeUndefined();
  });

  it('o aluno trocar a data de início recomeça a contagem, e a lista vazia sobe', async () => {
    await aDesde('2027-02-07');
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    const atual = (await aparelho.plano.getAtivo())!;
    await aparelho.plano.salvarEstrutura({ nome: 'Ciclo', dataInicio: atual.dataInicio, blocos: atual.blocos });
    expect(await historico()).toHaveLength(1);
    await aparelho.plano.salvarEstrutura({ nome: 'Ciclo', dataInicio: '2027-02-08', blocos: atual.blocos });
    expect(await historico()).toBeUndefined();
    expect((await enviar()).planos.find((p) => p.id === PLANO_ID)).toMatchObject({ historicoDoInicio: [] });
  });
});

describe('a cópia que vai ao personal', () => {
  it('mantém o formato, marca as linhas antigas e a posição continua legível pelas telas dele', async () => {
    await aDesde('2027-02-07');
    const publicada = versao(2, ['C', 'A', 'B'], { bloco: 2, semana: 1 });
    await usar(publicada);
    const copia = copiaDoRelatorioDoCiclo(await gerar(), 'prescrito-1', 2)!;
    expect(copia.blocos.map((b) => b.nome)).toEqual([
      // C e A ficaram antes de onde o aluno continuou; B é o atual.
      'C ⤼', 'A ⤼', 'B', 'A ↩', 'B ↩',
    ]);
    expect(Object.keys(copia.blocos[3]).sort()).toEqual(Object.keys(copia.blocos[0]).sort());
    expect(copia.blocos.every((b) => b.semanaInicial >= 1 && (b.semanaFinal ?? 1) >= 1)).toBe(true);

    const recebido = { ...copia, id: 'r', atualizadoEm: '2027-02-07T10:00:00.000Z' } as unknown as RelatorioCicloRecebido;
    const situacao = situacaoDoAluno({ compartilhando: true, relatorios: [recebido] }, 'prescrito-1', hoje);
    expect(situacao).toMatchObject({ tipo: 'posicao', indice: 2, nome: 'B', semana: 1 });
    const rascunho = rascunhoDoPlano(publicada);
    expect(posicaoSugerida(situacao, publicada, rascunho)).toEqual({ chave: rascunho.blocos[2].chave, semana: '1' });
  });
});

describe('bloco cortado cuja duração o aluno mudou no aparelho', () => {
  /** Na 2ª semana, o personal põe o aluno na 4ª do bloco A: duas semanas do A ficam antes do começo dele. */
  async function adiantadoNoBloco() {
    await aDesde('2027-01-11');
    const publicada = versao(2, ['A', 'B', 'C'], { bloco: 0, semana: 4 });
    await usar(publicada);
    return publicada;
  }
  const lidoPeloPersonal = async () => {
    const copia = copiaDoRelatorioDoCiclo(await gerar(), 'prescrito-1', 2)!;
    const recebido = { ...copia, id: 'r', atualizadoEm: '2027-01-11T10:00:00.000Z' } as unknown as RelatorioCicloRecebido;
    return { copia, situacao: situacaoDoAluno({ compartilhando: true, relatorios: [recebido] }, 'prescrito-1', hoje) };
  };

  it('com a duração publicada, a semana e a sugestão são as certas', async () => {
    const publicada = await adiantadoNoBloco();
    const { copia, situacao } = await lidoPeloPersonal();
    expect(copia.blocos[0].nome).toBe('A ⇤2');
    expect(situacao).toMatchObject({ semana: 4, blocos: [{ nome: 'A', semanas: 4 }, { semanas: 4 }, { semanas: 4 }] });
    const rascunho = rascunhoDoPlano(publicada);
    expect(posicaoSugerida(situacao, publicada, rascunho)).toEqual({ chave: rascunho.blocos[0].chave, semana: '4' });
  });

  it('com outra duração, a semana continua certa e nada é sugerido', async () => {
    const publicada = await adiantadoNoBloco();
    const atual = (await aparelho.plano.getAtivo())!;
    await aparelho.plano.salvarEstrutura({
      nome: 'Ciclo', dataInicio: atual.dataInicio, blocos: atual.blocos.map((b, i) => (i === 0 ? { ...b, semanas: 8 } : b)),
    });
    const { situacao } = await lidoPeloPersonal();
    expect(situacao).toMatchObject({ indice: 0, semana: 4, blocos: [{ nome: 'A', semanas: 8 }, { semanas: 4 }, { semanas: 4 }] });
    expect(posicaoSugerida(situacao, publicada, rascunhoDoPlano(publicada))).toBeNull();
  });
});

describe('histórico estragado no aparelho', () => {
  const bom = (de: string, ate: string) => ({ de, ate, inicio: de, blocos: [{ nome: 'A', objetivo: 'livre', semanas: 1, dias: ['seg'] }] });

  it.each([
    ['bloco nulo', null], ['bloco sem nome', { objetivo: 'livre', semanas: 1, dias: null }],
    ['semanas que não é número', { nome: 'A', semanas: '2', dias: null }], ['dias que não é lista', { nome: 'A', semanas: 1, dias: 3 }],
  ])('%s: o trecho fica de fora e os outros sobem', (_caso, estragado) => {
    const ruim = { ...bom('2027-01-11', '2027-01-17'), blocos: [estragado] } as unknown as TrechoDoHistorico;
    const primeiro = bom('2027-01-04', '2027-01-10');
    const ultimo = bom('2027-01-18', '2027-01-24');
    expect(historicoEnviavel([primeiro, ruim, ultimo])).toEqual([primeiro, ultimo]);
  });
});

describe('tamanho do histórico', () => {
  it('no limite de 60 trechos, o primeiro (o começo do aluno) fica', () => {
    let trechos: TrechoDoHistorico[] = [];
    for (let i = 0; i < 65; i += 1) trechos = fecharTrecho(trechos, '2027-01-04', [], somar('2027-01-11', i));
    expect(trechos).toHaveLength(60);
    expect(trechos[0].de).toBe('2027-01-04');
    expect(trechos[59].ate).toBe(somar('2027-01-11', 63));
  });
});

describe('mudança aplicada num aparelho sem as fichas da versão encerrada', () => {
  /** Conta restaurada noutro aparelho: chegam o plano, os blocos e as sessões; as fichas de cada dia, não. */
  async function restaurado() {
    await aDesde('2027-02-07');
    const enviado = await new SQLitePlanoSyncRepository(aparelho.db, undefined, () => 'aluno').getDirty();
    aparelho = montar();
    await new SQLitePlanoSyncRepository(aparelho.db).applyServerRows(enviado.planos, enviado.planoBlocos);
    await treinar(treinosEntre('2027-01-04', '2027-02-07'));
  }

  it('não inventa uma porcentagem: a aderência do período fica indisponível, e isso sobe para a conta', async () => {
    await restaurado();
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    await treinar(treinosEntre('2027-02-08', '2027-02-14'));
    await em('2027-02-14');
    const relatorio = await gerar();
    expect(relatorio.aderencia).toEqual({ feitos: 18, previstos: 0, cumpridos: 0, percentual: null, indisponivel: true });
    // A semana vivida já na versão nova, com as fichas dela, segue conhecida.
    expect(relatorio.semanas.map((s) => Boolean(s.indisponivel))).toEqual([true, true, true, true, true, false]);
    expect(relatorio.semanas[5]).toMatchObject({ cumpridos: 3, previstos: 3 });
    expect((await historico())![0].blocos.map((b) => b.dias)).toEqual([null, null]);

    const copia = copiaDoRelatorioDoCiclo(relatorio, 'prescrito-1', 2)!;
    expect(copia.aderencia).toEqual({ feitos: 18, previstos: 0, cumpridos: 0, percentual: null });
    expect(copia.blocos.map((b) => b.nome)).toEqual(['B', 'C', 'A ↩?', 'B ↩?']);
    const enviado = await new SQLitePlanoSyncRepository(aparelho.db, undefined, () => 'aluno').getDirty();
    expect(enviado.planos.find((p) => p.id === PLANO_ID)!.historicoDoInicio![0].blocos[0].dias).toBeNull();
  });

  it('com as fichas carregadas antes, os dias previstos são conhecidos', async () => {
    await restaurado();
    await aparelho.planos.carregarFichas(versao(1, ['A', 'B', 'C']));
    await usar(versao(2, ['B', 'C'], { bloco: 0, semana: 1 }));
    expect((await gerar()).aderencia).toEqual(tudo(15));
  });
});

describe('o fim do plano atual e o que já foi vivido', () => {
  /** Começou em 04/01, foi adiantado em 07/02 e depois apagou blocos no editor, sem mexer na data. */
  async function adiantadoQueApaga(restam: number) {
    await aDesde('2027-02-07');
    await usar(versao(2, ['A', 'B', 'C'], { bloco: 2, semana: 3 }));
    const atual = (await aparelho.plano.getAtivo())!;
    await aparelho.plano.salvarEstrutura({ nome: 'Ciclo', dataInicio: atual.dataInicio, blocos: atual.blocos.slice(0, restam) });
    return gerar();
  }

  it.each([2, 1])('com %i bloco(s) restante(s), a última semana vivida não se perde', async (restam) => {
    const relatorio = await adiantadoQueApaga(restam);
    expect(relatorio).toMatchObject({ estado: 'encerrado', inicio: '2027-01-04', fim: '2027-02-06', ate: '2027-02-06', semanasDecorridas: 5 });
    expect(relatorio.aderencia).toEqual(tudo(15));
    expect(copiaDoRelatorioDoCiclo(relatorio, 'prescrito-1', 2)).not.toBeNull();
  });

  it('dias entre o fim do plano e a mudança contam como treino feito, sem previsto, e a numeração não salta', async () => {
    hoje = data('2027-01-04');
    await usar(versao(1, ['A', 'B']));
    await treinar(treinosEntre('2027-01-04', '2027-03-24'));
    // Os dois blocos acabaram em 28/02 (24 dias previstos); a mudança vem na quarta, 24/03, o 25º.
    await em('2027-03-24');
    await usar(versao(2, ['C'], { bloco: 0, semana: 1 }));
    const relatorio = await gerar();
    expect(relatorio.semanas.map((s) => s.numero)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(relatorio.semanas[9]).toMatchObject({ feitos: 3, previstos: 0, cumpridos: 0 });
    expect(relatorio.aderencia).toMatchObject({ feitos: treinosEntre('2027-01-04', '2027-03-24').length, cumpridos: 25, previstos: 25 });
  });
});

describe('o que o app manda é sempre aceitável para a API', () => {
  const umBloco = (nome: string, semanas: number | null = 1) => ({ nome, objetivo: 'livre', semanas, dias: ['seg'] });
  const trecho = (de: string, ate: string, blocos = [umBloco('A')]) => ({ de, ate, inicio: de, blocos });

  it('guarda só os blocos vividos; acima de 20, o resto vira um bloco de previstos desconhecidos', () => {
    const muitos = Array.from({ length: 30 }, (_, i) => umBloco(`B${i}`));
    expect(fecharTrecho([], '2027-01-04', muitos, '2027-01-18')[0].blocos).toHaveLength(2);
    const [{ blocos }] = fecharTrecho([], '2027-01-04', muitos, '2027-12-01');
    expect(blocos).toHaveLength(20);
    expect(blocos[19]).toEqual({ nome: '…', objetivo: 'livre', semanas: null, dias: null });
  });

  it('corta nome estragado e deixa de fora trecho fora de ordem, sobreposto ou com data impossível', () => {
    const enviados = historicoEnviavel([
      trecho('2027-01-04', '2027-01-10', [umBloco('a\u0000b\uD800', 99)]),
      trecho('2027-01-09', '2027-01-20'),
      trecho('2027-02-30', '2027-03-01'),
      trecho('2027-01-11', '2027-01-09'),
      trecho('2027-01-11', '2027-01-17'),
    ]);
    expect(enviados.map((t) => t.de)).toEqual(['2027-01-04', '2027-01-11']);
    expect(enviados[0].blocos[0]).toMatchObject({ nome: 'ab', semanas: 52 });
  });
});
