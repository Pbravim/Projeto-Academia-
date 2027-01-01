import type { SyncChanges, SyncRequest, SyncResponse } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import { SQLiteExerciseAlternativeSyncRepository } from '../exercises/SQLiteExerciseAlternativeSyncRepository';
import { SQLiteExerciseRepository } from '../exercises/SQLiteExerciseRepository';
import { SQLiteMedidaCorporalRepository } from '../medidas/SQLiteMedidaCorporalRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteRegistroPesoRepository } from '../peso/SQLiteRegistroPesoRepository';
import { SQLitePlanoSyncRepository } from '../plano/SQLitePlanoSyncRepository';
import { SQLiteSerieRegistradaRepository } from '../sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { SyncEngine } from './SyncEngine';

/**
 * #297: aparelho com o relógio adiantado. O servidor repete `clampClientClocks` e o cursor de
 * `apps/api/src/sync/sync.service.ts` e a regra de `lww.ts`, para todas as tabelas.
 */

type Linha = Record<string, unknown> & { updatedAt: string | null; deletedAt: string | null };
type Tabela = Exclude<keyof SyncChanges, 'userSettings'>;

const MARGEM_DO_CURSOR_MS = 10_000;
const em = (minutos: number) => new Date(Date.parse('2026-12-10T12:00:00.000Z') + minutos * 60_000).toISOString();
const chave = (l: Linha) => (l.id as string | undefined) ?? `${l.exercicioId as string}|${l.alternativaId as string}`;
const relogio = (l: Linha) => ((l.updatedAt ?? '') >= (l.deletedAt ?? '') ? l.updatedAt ?? '' : l.deletedAt ?? '');

class Servidor {
  agora = em(0);
  readonly tabelas = new Map<string, Map<string, { linha: Linha; em: string }>>();
  /** Ids que os appliers pulam (linha de outro dono, pai desconhecido). */
  readonly recusadas = new Set<string>();

  sync({ since, changes }: SyncRequest): SyncResponse {
    for (const [tabela, linhas] of Object.entries(structuredClone(changes)) as [string, Linha[]][]) {
      const guardadas = this.tabela(tabela);
      for (const l of linhas) {
        if (l.updatedAt && l.updatedAt > this.agora) l.updatedAt = this.agora;
        if (l.deletedAt && l.deletedAt > this.agora) l.deletedAt = this.agora;
        if (this.recusadas.has(chave(l))) continue;
        const guardada = guardadas.get(chave(l))?.linha;
        const vence = guardada && relogio(l) < relogio(guardada) ? guardada : this.comoGuarda(tabela, l, guardada);
        guardadas.set(chave(l), { linha: vence, em: this.agora });
      }
    }
    const serverChanges = { userSettings: [] } as unknown as Record<string, unknown[]>;
    for (const tabela of Object.keys(COLUNA)) {
      serverChanges[tabela] = [...this.tabela(tabela).values()].filter((g) => !since || g.em > since).map((g) => structuredClone(g.linha));
    }
    const cursor = new Date(Math.max(since ? Date.parse(since) : 0, Date.parse(this.agora) - MARGEM_DO_CURSOR_MS)).toISOString();
    return { serverChanges: serverChanges as unknown as SyncChanges, newCursor: cursor };
  }

  linha(tabela: Tabela, id: string) { return this.tabela(tabela).get(id)?.linha; }

  private tabela(nome: string) {
    if (!this.tabelas.has(nome)) this.tabelas.set(nome, new Map());
    return this.tabelas.get(nome)!;
  }

  /** O que os appliers mudam: `createdAt` só na criação, arquivamento à parte e JSON em outra ordem de chaves. */
  private comoGuarda(tabela: string, l: Linha, guardada?: Linha): Linha {
    const linha: Linha = { ...l, ...(guardada && 'createdAt' in guardada ? { createdAt: guardada.createdAt } : {}) };
    if (tabela === 'treinos') return { ...linha, arquivado: guardada?.arquivado ?? false, arquivamentoVersao: guardada?.arquivamentoVersao ?? 0 };
    if (tabela === 'sessaoTreinos' && !this.tabela('treinos').has(l.treinoId as string)) linha.treinoId = null;
    if (tabela === 'medidasCorporais') linha.valores = Object.fromEntries(Object.entries(l.valores as object).reverse());
    return linha;
  }
}

/** Tabela do app e uma coluna editável de cada campo do sync. */
const COLUNA: Record<Tabela, { tabela: string; coluna: string; campo: string; valor: string | number; id: string; onde: string }> = {
  exercises: { tabela: 'exercises', coluna: 'category', campo: 'category', valor: 'Editada', id: 'ex', onde: `id = 'ex'` },
  treinos: { tabela: 'treinos', coluna: 'objetivo', campo: 'objetivo', valor: 'Editado', id: 'tr', onde: `id = 'tr'` },
  treinoExercicios: { tabela: 'treino_exercicios', coluna: 'carga_padrao', campo: 'cargaPadrao', valor: 77, id: 'te', onde: `id = 'te'` },
  sessaoTreinos: { tabela: 'sessao_treinos', coluna: 'status', campo: 'status', valor: 'finalizada', id: 'st', onde: `id = 'st'` },
  sessaoExercicios: { tabela: 'sessao_exercicios', coluna: 'carga_padrao', campo: 'cargaPadrao', valor: 77, id: 'se', onde: `id = 'se'` },
  seriesRegistradas: { tabela: 'series_registradas', coluna: 'carga_kg', campo: 'cargaKg', valor: 77, id: 'sr', onde: `id = 'sr'` },
  serieSegmentos: { tabela: 'serie_segmentos', coluna: 'carga_kg', campo: 'cargaKg', valor: 77, id: 'sg', onde: `id = 'sg'` },
  registrosPeso: { tabela: 'registros_peso', coluna: 'peso_kg', campo: 'pesoKg', valor: 77, id: 'rp', onde: `id = 'rp'` },
  exerciseAlternatives: { tabela: 'exercise_alternatives', coluna: 'deleted_at', campo: 'deletedAt', valor: em(20), id: 'ex|ex2', onde: `exercicio_id = 'ex'` },
  planos: { tabela: 'planos', coluna: 'nome', campo: 'nome', valor: 'Editado', id: 'pl', onde: `id = 'pl'` },
  planoBlocos: { tabela: 'plano_blocos', coluna: 'nome', campo: 'nome', valor: 'Editado', id: 'pb', onde: `id = 'pb'` },
  medidasCorporais: { tabela: 'medidas_corporais', coluna: 'observacao', campo: 'observacao', valor: 'Editada', id: 'mc', onde: `id = 'mc'` },
};
const TABELAS = Object.keys(COLUNA) as Tabela[];

class Aparelho {
  readonly db: SQLiteDatabaseClient = createTestDatabase();
  private readonly ajustes = new Map<string, string>();
  enviado: SyncChanges | null = null;
  /** O que acontece no aparelho enquanto o pedido está na rede. */
  duranteOEnvio: () => Promise<void> = async () => undefined;

  constructor(private readonly servidor: Servidor) {}

  /** Sem o plano padrão da instalação: com dois planos ativos, o app desliga um, e isso é outra edição. */
  async preparar(): Promise<this> {
    await this.db.run('DELETE FROM planos');
    return this;
  }

  async sincronizar() {
    const { db } = this;
    await new SyncEngine(
      { sync: async (pedido) => {
        this.enviado = structuredClone(pedido.changes);
        const resposta = this.servidor.sync(pedido);
        await this.duranteOEnvio();
        return resposta;
      } },
      { getItem: async (k) => this.ajustes.get(k) ?? null, setItem: async (k, v) => { this.ajustes.set(k, v); } },
      new SQLiteExerciseRepository(db), new SQLiteTreinoRepository(db), new SQLiteTreinoExercicioRepository(db),
      new SQLiteSessaoTreinoRepository(db), new SQLiteSessaoExercicioRepository(db), new SQLiteSerieRegistradaRepository(db),
      new SQLiteSerieSegmentoRepository(db), new SQLiteRegistroPesoRepository(db), new SQLiteExerciseAlternativeSyncRepository(db), db,
      { attempts: 1, baseDelayMs: 0 }, undefined, new SQLitePlanoSyncRepository(db, () => this.servidor.agora), new SQLiteMedidaCorporalRepository(db),
    ).run();
  }

  /** Uma linha em cada tabela, com a data do relógio do aparelho. */
  async criarTudo(t: string) {
    const inserir = (sql: string, ...valores: (string | number)[]) => this.db.run(sql, valores);
    for (const id of ['ex', 'ex2']) {
      await inserir(`INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
        VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, ?, ?, 1)`, id, `Meu ${id}`, `meu ${id}`, t, t);
    }
    await inserir(`INSERT INTO exercise_alternatives (exercicio_id, alternativa_id, updated_at, dirty) VALUES ('ex', 'ex2', ?, 1)`, t);
    await inserir(`INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES ('tr', 'Treino A', ?, ?, 1)`, t, t);
    await inserir(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem, updated_at, dirty) VALUES ('te', 'tr', 'ex', 1, ?, 1)`, t);
    await inserir(`INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty)
      VALUES ('st', 'tr', 'Treino A', ?, 'em_andamento', ?, 1)`, t, t);
    await inserir(`INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
      VALUES ('se', 'st', 'ex', 1, 'Meu ex', 'Costas', 'Isolado', ?, 1)`, t);
    await inserir(`INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, carga_kg, repeticoes, updated_at, dirty) VALUES ('sr', 'se', 1, 80, 8, ?, 1)`, t);
    await inserir(`INSERT INTO serie_segmentos (id, serie_id, ordem, carga_kg, repeticoes, created_at, updated_at, dirty) VALUES ('sg', 'sr', 2, 60, 8, ?, ?, 1)`, t, t);
    await inserir(`INSERT INTO registros_peso (id, peso_kg, data_registro, updated_at, dirty) VALUES ('rp', 80, '2026-12-10', ?, 1)`, t);
    await inserir(`INSERT INTO planos (id, nome, ativo, created_at, updated_at, dirty) VALUES ('pl', 'Ciclo', 1, ?, ?, 1)`, t, t);
    await inserir(`INSERT INTO plano_blocos (id, plano_id, ordem, nome, updated_at, dirty) VALUES ('pb', 'pl', 1, 'Base', ?, 1)`, t);
    await inserir(`INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES ('pb', 'seg', 'tr')`);
    await inserir(`INSERT INTO medidas_corporais (id, data_registro, valores, created_at, updated_at, dirty)
      VALUES ('mc', '2026-12-10', '{"circ.cintura":80,"circ.quadril":95}', ?, ?, 1)`, t, t);
  }

  editar(nome: Tabela, t: string, valor: string | number = COLUNA[nome].valor) {
    const { tabela, coluna, onde } = COLUNA[nome];
    return this.db.run(`UPDATE ${tabela} SET ${coluna} = ?, updated_at = ?, dirty = 1 WHERE ${onde}`, [valor, t]);
  }

  ler(nome: Tabela) {
    const { tabela, coluna, onde } = COLUNA[nome];
    return this.db.getFirst<{ valor: string | number | null; updated_at: string; dirty: number }>(
      `SELECT ${coluna} AS valor, updated_at, dirty FROM ${tabela} WHERE ${onde}`);
  }

  async pendentes(): Promise<Tabela[]> {
    const lista: Tabela[] = [];
    for (const t of TABELAS) {
      // O catálogo embutido nasce marcado, mas nunca sobe.
      const queSobem = t === 'exercises' ? 'AND is_custom = 1' : '';
      if (await this.db.getFirst(`SELECT 1 FROM ${COLUNA[t].tabela} WHERE dirty = 1 ${queSobem}`)) lista.push(t);
    }
    return lista;
  }
}

let servidor: Servidor;
/** O relógio de A está duas horas adiantado; o de B, certo. */
let a: Aparelho;
let b: Aparelho;

beforeEach(async () => {
  servidor = new Servidor();
  [a, b] = [await new Aparelho(servidor).preparar(), await new Aparelho(servidor).preparar()];
  await a.criarTudo(em(120));
  await a.sincronizar();
});

it('o primeiro envio já é confirmado em todas as tabelas, e nada sobe de novo', async () => {
  expect(await a.pendentes()).toEqual([]);

  servidor.agora = em(1);
  await a.sincronizar();
  expect(Object.values(a.enviado!).flat()).toEqual([]);
  // O sync seguinte repete os últimos segundos, e o aparelho fica com a data que o servidor guardou.
  for (const t of TABELAS) expect([t, (await a.ler(t))?.updated_at]).toEqual([t, em(0)]);
});

describe.each(TABELAS)('%s', (tabela) => {
  const { campo, valor, id } = COLUNA[tabela];

  it('a edição feita depois em outro aparelho não é desfeita', async () => {
    servidor.agora = em(10);
    await b.sincronizar();
    await b.editar(tabela, em(20));
    servidor.agora = em(21);
    await b.sincronizar();

    for (const minuto of [30, 31]) {
      servidor.agora = em(minuto);
      await a.sincronizar();
      await b.sincronizar();
    }

    expect(servidor.linha(tabela, id)?.[campo]).toBe(valor);
    for (const aparelho of [a, b]) expect(await aparelho.ler(tabela)).toEqual({ valor, updated_at: em(20), dirty: 0 });
  });

  it.each([
    ['com o relógio ainda adiantado', em(121)],
    ['com o relógio acertado nesse meio-tempo', em(6)],
  ])('editada durante o envio, %s: continua pendente e sobe no próximo', async (_caso, t) => {
    await a.editar(tabela, em(120), tabela === 'exerciseAlternatives' ? em(120) : valor);
    const outro = tabela === 'sessaoTreinos' ? 'em_andamento' : tabela === 'exerciseAlternatives' ? t : typeof valor === 'number' ? 99 : 'Outra';
    a.duranteOEnvio = () => a.editar(tabela, t, outro);
    servidor.agora = em(5);
    await a.sincronizar();
    expect(await a.ler(tabela)).toEqual({ valor: outro, updated_at: t, dirty: 1 });

    a.duranteOEnvio = async () => undefined;
    servidor.agora = em(7);
    await a.sincronizar();
    expect(await a.pendentes()).toEqual([]);
    if (tabela !== 'exerciseAlternatives') expect(servidor.linha(tabela, id)?.[campo]).toBe(outro);
  });
});

it('exclusão com data futura também é confirmada', async () => {
  // `delete` lê o relógio duas vezes: a exclusão pode ficar 1 ms depois da edição.
  await a.db.run(`UPDATE exercises SET updated_at = ?, deleted_at = ?, dirty = 1 WHERE id = 'ex'`, [em(125), em(125).replace('.000Z', '.001Z')]);
  servidor.agora = em(5);
  await a.sincronizar();
  expect(await a.pendentes()).toEqual([]);
  expect(servidor.linha('exercises', 'ex')?.deletedAt).toBe(em(5));
});

it('envio recusado: a versão velha do servidor não apaga a edição daqui', async () => {
  servidor.recusadas.add('te');
  await a.editar('treinoExercicios', em(125));
  // Dentro da margem do cursor: a versão guardada volta nesta mesma resposta.
  servidor.agora = em(0.1);
  await a.sincronizar();
  expect(await a.ler('treinoExercicios')).toEqual({ valor: 77, updated_at: em(125), dirty: 1 });
});

it.each([
  ['a edição daqui não vira exclusão confirmada', null, em(0.05)],
  ['a exclusão daqui não é dada como feita', em(125), null],
])('envio recusado com o mesmo conteúdo, mas um lado excluído: %s', async (_caso, excluidaAqui, excluidaLa) => {
  servidor.recusadas.add('te');
  servidor.linha('treinoExercicios', 'te')!.deletedAt = excluidaLa;
  await a.db.run(`UPDATE treino_exercicios SET updated_at = ?, deleted_at = ?, dirty = 1 WHERE id = 'te'`, [em(125), excluidaAqui]);
  servidor.agora = em(0.1);
  await a.sincronizar();
  expect(await a.db.getFirst(`SELECT updated_at, deleted_at, dirty FROM treino_exercicios WHERE id = 'te'`))
    .toEqual({ updated_at: em(125), deleted_at: excluidaAqui, dirty: 1 });
});

it('treino editado e arquivado: a edição é confirmada mesmo que o arquivamento volte diferente', async () => {
  await a.editar('treinos', em(125));
  await new SQLiteTreinoRepository(a.db).setArquivado('tr', true);
  servidor.agora = em(5);
  await a.sincronizar();
  // O servidor daqui devolve o arquivamento como estava nele.
  expect(a.enviado!.treinos[0]).toMatchObject({ arquivado: true });
  expect(servidor.linha('treinos', 'tr')).toMatchObject({ arquivado: false });
  expect(await a.ler('treinos')).toEqual({ valor: 'Editado', updated_at: em(125), dirty: 0 });
});

it('sessão cuja ficha a conta não conhece: confirmada mesmo voltando sem a ligação', async () => {
  const novo = await new Aparelho(new Servidor()).preparar();
  await novo.criarTudo(em(120));
  await novo.db.run('UPDATE treinos SET dirty = 0');
  await novo.sincronizar();
  expect(await novo.pendentes()).toEqual([]);
  expect((await novo.db.getFirst<{ treino_id: string }>(`SELECT treino_id FROM sessao_treinos WHERE id = 'st'`))?.treino_id).toBe('tr');
});
