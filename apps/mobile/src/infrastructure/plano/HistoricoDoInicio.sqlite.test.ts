import type { PlanoPrescritoRecebido, RelatorioCicloRecebido, TrechoDoHistorico } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { copiaDoRelatorioDoCiclo } from '../../application/plano/copiaDoRelatorioDoCiclo';
import { PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { GerarRelatorioDoCicloUseCase } from '../../application/plano/use-cases/GerarRelatorioDoCicloUseCase';
import { fecharTrecho } from '../../domain/plano/historicoDoInicio';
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
    expect((await historico())![0].blocos.map((b) => b.dias)).toEqual([TRES_DIAS, TRES_DIAS, TRES_DIAS]);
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
      'C', 'A', 'B', 'A (antes da mudança do plano)', 'B (antes da mudança do plano)',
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

describe('tamanho do histórico', () => {
  it('no limite de 60 trechos, o primeiro (o começo do aluno) fica', () => {
    let trechos: TrechoDoHistorico[] = [];
    for (let i = 0; i < 65; i += 1) trechos = fecharTrecho(trechos, '2027-01-04', [], somar('2027-01-11', i));
    expect(trechos).toHaveLength(60);
    expect(trechos[0].de).toBe('2027-01-04');
    expect(trechos[59].ate).toBe(somar('2027-01-11', 63));
  });
});
