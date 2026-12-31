import type { PlanoPrescritoRecebido } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanosPrescritosLocais } from './SQLitePlanosPrescritosLocais';
import { SQLitePlanoSyncRepository } from './SQLitePlanoSyncRepository';

const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
const bloco = (nome: string) => ({
  nome, objetivo: 'livre' as const, semanas: 4, regra: 'livre' as const,
  dias: DIAS.map((d) => ({ dia: d, prescricaoId: null, nome: null })),
});
const versao = (numero: number, nomes: string[], over: Partial<PlanoPrescritoRecebido> = {}): PlanoPrescritoRecebido => ({
  id: 'prescrito-1', vinculoId: 'v', nomePersonal: 'Marina', versao: numero, publicadoEm: '2026-12-29T10:00:00.000Z', nome: 'Ciclo',
  blocos: nomes.map(bloco), ...over,
});
const POSICAO = { bloco: 0, semana: 2, desdeVersao: 2 };
const semA = () => versao(2, ['B', 'C'], { posicaoDoAluno: POSICAO });
/** Versão seguinte sem mudança de blocos: o servidor repete a posição e a versão de origem. */
const v3 = () => versao(3, ['B', 'C'], { posicaoDoAluno: POSICAO });
const dia = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };

let db: SQLiteDatabaseClient;
let conta: string;
let hoje: Date;
let plano: SQLitePlanoRepository;
let locais: SQLitePlanosPrescritosLocais;
let planos: PlanosPrescritos;
let recebidos: PlanoPrescritoRecebido[];

const inicio = async () => (await plano.getAtivo())?.dataInicio;
const blocoEmUso = async () => { const ativo = await plano.getAtivo(); return ativo?.blocos.find((b) => b.id === ativo.blocoAplicadoId)?.nome; };
const usar = (p: PlanoPrescritoRecebido) => planos.usar(p, '2027-02-10');

beforeEach(async () => {
  db = createTestDatabase();
  conta = 'aluno';
  hoje = dia('2027-01-04');
  recebidos = [];
  let relogio = Date.parse('2026-12-29T10:00:00.000Z');
  const agora = () => new Date(relogio += 1000).toISOString();
  plano = new SQLitePlanoRepository(db, agora);
  locais = new SQLitePlanosPrescritosLocais(db, agora);
  planos = new PlanosPrescritos(() => conta, () => ({ planosRecebidos: async () => recebidos }), locais,
    { execute: () => new AplicarBlocoDoDiaUseCase(plano).execute(hoje) }, () => undefined, () => hoje);
});

/** Começou em 04/01 a versão 1 (A, B, C); hoje, 10/02, está na semana 6 (B, semana 2). */
async function naSemanaSeis() {
  await planos.usar(versao(1, ['A', 'B', 'C']), '2027-01-04');
  hoje = dia('2027-02-10');
  await new AplicarBlocoDoDiaUseCase(plano).execute(hoje);
  expect(await blocoEmUso()).toBe('B');
}

describe('aplicar a versão nova com a posição do aluno', () => {
  it('anuncia antes e muda o início para continuar no bloco escolhido', async () => {
    await naSemanaSeis();
    recebidos = [semA()];
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'atualizacao', continuaEm: { bloco: 'B', semana: 2 } }] });
    await usar(semA());
    expect(await inicio()).toBe('2027-02-01');
    expect(await blocoEmUso()).toBe('B');
  });

  it('aplica uma vez só: repetir a versão ou consultar de novo não mexe na data', async () => {
    await naSemanaSeis();
    await usar(semA());
    hoje = dia('2027-03-03');
    recebidos = [semA()];
    const { planos: [emUso] } = await planos.recebidos();
    expect(emUso).not.toHaveProperty('continuaEm');
    await usar(semA());
    await planos.carregarFichas(semA());
    expect(await inicio()).toBe('2027-02-01');
    expect(await blocoEmUso()).toBe('C');
  });

  it('blocos da versão que já vieram pela conta não são aplicados de novo', async () => {
    await naSemanaSeis();
    await usar(semA());
    // Como num segundo aparelho: os blocos e a data chegaram pela conta, a marca local da versão não.
    await db.run('UPDATE planos SET prescrito_versao = NULL');
    hoje = dia('2027-03-03');
    await usar(semA());
    expect(await inicio()).toBe('2027-02-01');
  });

  it('versão sem posição mantém a data de início', async () => {
    await naSemanaSeis();
    await usar(versao(2, ['B', 'C']));
    expect(await inicio()).toBe('2027-01-04');
    expect(await blocoEmUso()).toBe('C');
  });

  it('plano ainda não usado ignora a posição e começa na data escolhida', async () => {
    recebidos = [semA()];
    const { planos: [novo] } = await planos.recebidos();
    expect(novo).not.toHaveProperty('continuaEm');
    await planos.usar(semA(), '2027-01-04');
    expect(await inicio()).toBe('2027-01-04');
  });

  it('começo no futuro ignora a posição', async () => {
    await planos.usar(versao(1, ['A', 'B', 'C']), '2027-01-11');
    recebidos = [semA()];
    const { planos: [atualizacao] } = await planos.recebidos();
    expect(atualizacao).not.toHaveProperty('continuaEm');
    await usar(semA());
    expect(await inicio()).toBe('2027-01-11');
  });

  it('plano guardado não muda de data, e outra conta não enxerga o plano desta', async () => {
    await naSemanaSeis();
    await locais.voltarPara('aluno', 'plano-padrao');
    await expect(locais.inicioAoAplicar('aluno', semA(), hoje)).resolves.toBeNull();
    await locais.voltarPara('aluno', 'prescrito:aluno:prescrito-1');
    await expect(locais.inicioAoAplicar('aluno', semA(), hoje)).resolves.toBe('2027-02-01');
    await expect(locais.inicioAoAplicar('outra', semA(), hoje)).resolves.toBeNull();
    conta = 'outra';
    await usar(semA());
    await expect(db.getFirst('SELECT data_inicio FROM planos WHERE id = ?', ['prescrito:aluno:prescrito-1']))
      .resolves.toEqual({ data_inicio: '2027-01-04' });
  });
});

describe('posição herdada pelas versões seguintes', () => {
  const anuncio = async (p: PlanoPrescritoRecebido) => { recebidos = [p]; return (await planos.recebidos()).planos[0].continuaEm; };

  it('quem pula da versão 1 para a 3 é posicionado', async () => {
    await naSemanaSeis();
    await expect(anuncio(v3())).resolves.toEqual({ bloco: 'B', semana: 2 });
    await usar(v3());
    expect(await inicio()).toBe('2027-02-01');
    expect(await blocoEmUso()).toBe('B');
  });

  it('quem já aplicou a 2 não é movido de novo pela 3', async () => {
    await naSemanaSeis();
    await usar(semA());
    hoje = dia('2027-03-03');
    await expect(anuncio(v3())).resolves.toBeUndefined();
    await usar(v3());
    expect(await inicio()).toBe('2027-02-01');
    expect(await blocoEmUso()).toBe('C');
  });

  it('de 1 para 2 para 3, move uma vez só', async () => {
    await naSemanaSeis();
    await usar(semA());
    expect(await inicio()).toBe('2027-02-01');
    hoje = dia('2027-02-17');
    await usar(v3());
    expect(await inicio()).toBe('2027-02-01');
  });

  it('versão 2 que chegou só pela conta não é reaplicada pela 3', async () => {
    await naSemanaSeis();
    await usar(semA());
    await db.run('UPDATE planos SET prescrito_versao = NULL');
    hoje = dia('2027-03-03');
    await usar(v3());
    expect(await inicio()).toBe('2027-02-01');
  });

  it('sem a versão de origem, vale a própria versão recebida', async () => {
    await naSemanaSeis();
    await usar(versao(3, ['B', 'C'], { posicaoDoAluno: { bloco: 0, semana: 2 } }));
    expect(await inicio()).toBe('2027-02-01');
  });

  it('quem começa pela versão 3 não é posicionado', async () => {
    await planos.usar(v3(), '2027-01-04');
    expect(await inicio()).toBe('2027-01-04');
  });
});

describe('o aluno trocou os blocos do personal pelos dele depois de aplicar', () => {
  it('num segundo aparelho, os blocos apagados que vieram pela conta impedem mover de novo', async () => {
    await naSemanaSeis();
    await usar(semA());
    // Como a edição do plano faz: apaga (sem remover) os do personal e cria o próprio.
    await db.run("UPDATE plano_blocos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE plano_id = 'prescrito:aluno:prescrito-1'", ['2027-02-11', '2027-02-11']);
    await db.run(
      "INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, updated_at) VALUES ('meu', 'prescrito:aluno:prescrito-1', 1, 'Meu', 'livre', NULL, 'livre', '2027-02-11')");
    const enviado = await new SQLitePlanoSyncRepository(db, undefined, () => 'aluno').getDirty();

    const outro = createTestDatabase();
    await new SQLitePlanoSyncRepository(outro).applyServerRows(enviado.planos, enviado.planoBlocos);
    const locaisDoOutro = new SQLitePlanosPrescritosLocais(outro);
    await expect(locaisDoOutro.doPersonal('aluno')).resolves.toMatchObject([{ ativo: true, versao: null, versaoDosBlocos: null }]);
    await expect(locaisDoOutro.inicioAoAplicar('aluno', v3(), dia('2027-03-03'))).resolves.toBeNull();
    await locaisDoOutro.adotar('aluno', v3(), '2027-03-03', dia('2027-03-03'));
    await expect(outro.getFirst("SELECT data_inicio FROM planos WHERE id = 'prescrito:aluno:prescrito-1'")).resolves.toEqual({ data_inicio: '2027-02-01' });
  });
});

describe('depois de aplicar uma versão', () => {
  const comAviso = (aposUsar: () => void) => new PlanosPrescritos(() => conta, () => ({ planosRecebidos: async () => recebidos }), locais,
    { execute: () => new AplicarBlocoDoDiaUseCase(plano).execute(hoje) }, () => undefined, () => hoje, aposUsar);

  it('avisa quem manda o relatório, já com o plano na versão nova', async () => {
    await naSemanaSeis();
    const vistos: unknown[] = [];
    let leitura: Promise<unknown> = Promise.resolve();
    await comAviso(() => { leitura = inicio().then((data) => vistos.push(data)); }).usar(semA(), '2027-02-10');
    await leitura;
    expect(vistos).toEqual(['2027-02-01']);
  });

  it('falha no envio não falha a aplicação', async () => {
    await naSemanaSeis();
    await expect(comAviso(() => { throw new Error('rede'); }).usar(semA(), '2027-02-10')).resolves.toBeUndefined();
    expect(await inicio()).toBe('2027-02-01');
  });

  it('carregar fichas, voltar a um plano ou uma aplicação que falha não avisam', async () => {
    await naSemanaSeis();
    let avisos = 0;
    const comContagem = comAviso(() => { avisos += 1; });
    await comContagem.carregarFichas(versao(1, ['A', 'B', 'C']));
    await comContagem.voltarPara('plano-padrao');
    conta = '';
    await expect(comContagem.usar(semA(), '2027-02-10')).rejects.toThrow();
    expect(avisos).toBe(0);
  });
});
