import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { ExerciseSeedLoader } from './ExerciseSeedLoader';
import { logoDepoisDe } from './reservarNomeDoCatalogo';
import { SQLiteAvisosExercicioRenomeado } from './SQLiteAvisosExercicioRenomeado';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * #277 com mais de um aparelho: a renomeação automática não pode vencer uma edição ou exclusão de verdade.
 * O servidor daqui repete a regra de `apps/api/src/sync/lww.ts`: última escrita vence, na linha inteira, e a
 * linha que o aparelho atrasado perdeu volta para ele no mesmo sync.
 */

const BASE = '2026-12-01T10:00:00.000Z';
const DEPOIS = '2026-12-02T10:00:00.000Z';

const relogio = (r: ExerciseSyncRow) => ((r.updatedAt ?? '') >= (r.deletedAt ?? '') ? r.updatedAt : r.deletedAt ?? '');

class Servidor {
  readonly linhas = new Map<string, { linha: ExerciseSyncRow; rev: number }>();
  private rev = 0;
  /** O servidor de verdade não promete ordem: por padrão vai a de criação; ligado, a contrária. */
  ordemInvertida = false;

  trocar(enviadas: ExerciseSyncRow[], cursor: number): { linhas: ExerciseSyncRow[]; cursor: number } {
    this.rev += 1;
    for (const enviada of enviadas) {
      const guardada = this.linhas.get(enviada.id)?.linha;
      const guardadaVence = guardada !== undefined && relogio(enviada) < relogio(guardada);
      this.linhas.set(enviada.id, { linha: guardadaVence ? guardada : enviada, rev: this.rev });
    }
    const linhas = [...this.linhas.values()].filter((l) => l.rev > cursor).map((l) => l.linha);
    return { linhas: this.ordemInvertida ? linhas.reverse() : linhas, cursor: this.rev };
  }

  linha(id: string) { return this.linhas.get(id)?.linha; }
}

class Aparelho {
  private cursor = 0;
  readonly avisos: SQLiteAvisosExercicioRenomeado;
  private constructor(readonly db: SQLiteDatabaseClient, readonly repo: SQLiteExerciseRepository, private readonly servidor: Servidor) {
    this.avisos = new SQLiteAvisosExercicioRenomeado(db);
  }

  static novo(servidor: Servidor): Aparelho {
    const db = createTestDatabase();
    return new Aparelho(db, new SQLiteExerciseRepository(db), servidor);
  }

  /** Devolve quantas linhas subiram. */
  async sincronizar(): Promise<number> {
    const enviadas = await this.repo.getDirty();
    const resposta = this.servidor.trocar(enviadas, this.cursor);
    this.cursor = resposta.cursor;
    await this.db.withTransaction(() => this.repo.applyServerRows(resposta.linhas));
    return enviadas.length;
  }

  /** O app novo chega: o catálogo passa a ter "Remada Nova". */
  atualizarApp(): Promise<void> {
    return this.db.withTransaction(() => new ExerciseSeedLoader(this.repo).loadSeedFile({
      catalog_version: 2,
      exercises: [{
        id: 'cat-n', name: 'Remada Nova', name_variations: [], group_muscles: ['Costas'], category: 'Composto', equipment: null,
        primary_equipment: null, secondary_equipment: null, movement_pattern: null, musculo_alvo: [], stabilizers: [], execution_type: null,
        equivalent_alternatives: [], muscle_group_alternatives: [],
      }],
    }));
  }

  criar(id: string, name: string, updatedAt = BASE): Promise<void> {
    return this.db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
       VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, ?, ?, 1)`, [id, name, name.toLowerCase(), BASE, updatedAt],
    );
  }

  linha(id = 'meu') {
    return this.db.getFirst<{ name: string; category: string; updated_at: string; deleted_at: string | null; dirty: number }>(
      'SELECT name, category, updated_at, deleted_at, dirty FROM exercises WHERE id = ?', [id]);
  }

  async pares() { return (await this.avisos.pendentes()).map((a) => [a.nomeAntigo, a.nomeNovo]); }
}

let servidor: Servidor;
let a: Aparelho;
let b: Aparelho;

beforeEach(async () => {
  servidor = new Servidor();
  a = Aparelho.novo(servidor);
  b = Aparelho.novo(servidor);
  await a.criar('meu', 'Remada Nova');
  await a.sincronizar();
  await b.sincronizar();
});

/** Até ninguém ter o que enviar; se não parar, os aparelhos estão em laço. */
async function estabilizar(): Promise<void> {
  for (let rodada = 0; rodada < 5; rodada += 1) {
    if ((await a.sincronizar()) + (await b.sincronizar()) > 0) continue;
    // O último pull também pode ter deixado algo por enviar.
    if ((await a.repo.getDirty()).length + (await b.repo.getDirty()).length === 0) return;
  }
  throw new Error('os aparelhos não param de enviar');
}

describe.each([
  ['o exercício renomeado chega antes do que ficou com o nome dele', false],
  ['o exercício renomeado chega depois do que ficou com o nome dele', true],
])('nome antigo reaproveitado em outro aparelho: %s', (_ordem, ordemInvertida) => {
  const editarEReaproveitarNome = async () => {
    servidor.ordemInvertida = ordemInvertida;
    await new UpdateExerciseUseCase({ exerciseRepository: a.repo, now: () => new Date(DEPOIS) })
      .execute({ id: 'meu', name: 'Zzz Alta', groupMuscles: ['Costas'], category: 'Editada' });
    await a.criar('segundo', 'Remada Nova', DEPOIS);
    await a.sincronizar();
  };
  const conferir = async () => {
    expect(servidor.linha('meu')).toMatchObject({ name: 'Zzz Alta', category: 'Editada', updatedAt: DEPOIS, deletedAt: null });
    expect(servidor.linha('segundo')).toMatchObject({ name: 'Remada Nova', updatedAt: DEPOIS });
    for (const aparelho of [a, b]) {
      expect(await aparelho.linha()).toMatchObject({ name: 'Zzz Alta', category: 'Editada', deleted_at: null, dirty: 0 });
      expect(await aparelho.linha('segundo')).toMatchObject({ name: 'Remada Nova', dirty: 0 });
    }
  };

  it('a edição chega inteira ao aparelho atrasado e não é desfeita no servidor', async () => {
    await editarEReaproveitarNome();
    await b.sincronizar();
    await estabilizar();
    await conferir();
  });

  it('a cópia atrasada está excluída desde antes da edição: a exclusão não volta como se fosse nova', async () => {
    const antes = '2026-12-01T12:00:00.000Z';
    await b.db.run(`UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [antes, antes]);
    await editarEReaproveitarNome();
    await b.sincronizar();
    await estabilizar();
    await conferir();
  });
});

describe('linha do servidor mais velha que a daqui', () => {
  const velha = () => servidor.linha('meu') as ExerciseSyncRow;
  let aparelho: Aparelho;
  beforeEach(async () => {
    aparelho = Aparelho.novo(servidor);
    await aparelho.criar('meu', 'Outro Nome', DEPOIS);
  });

  it('com um nome do catálogo: não muda nada nem inventa aviso', async () => {
    await aparelho.atualizarApp();
    await aparelho.repo.applyServerRows([velha()]);

    expect(await aparelho.linha()).toMatchObject({ name: 'Outro Nome', updated_at: DEPOIS, dirty: 1 });
    expect(await aparelho.pares()).toEqual([]);
  });

  it('com o nome de outro exercício do usuário: não renomeia o outro', async () => {
    await aparelho.criar('vizinho', 'Remada Nova');
    await aparelho.repo.applyServerRows([velha()]);

    expect((await aparelho.linha('vizinho'))?.name).toBe('Remada Nova');
  });

  it('conta a data da exclusão quando ela é a maior, como no servidor', async () => {
    await aparelho.db.run(`UPDATE exercises SET updated_at = ?, deleted_at = ? WHERE id = 'meu'`, [BASE, DEPOIS]);
    await aparelho.repo.applyServerRows([{ ...velha(), updatedAt: '2026-12-01T20:00:00.000Z' }]);
    expect(await aparelho.linha()).toMatchObject({ name: 'Outro Nome', deleted_at: DEPOIS, dirty: 1 });

    await aparelho.repo.applyServerRows([{ ...velha(), deletedAt: '2026-12-03T10:00:00.000Z' }]);
    expect(await aparelho.linha()).toMatchObject({ deleted_at: '2026-12-03T10:00:00.000Z', dirty: 0 });
  });
});

describe('aparelho atrasado recebe o app novo', () => {
  it('a edição mais nova feita em outro aparelho sobrevive, e o sufixo sobe por cima dela', async () => {
    await new UpdateExerciseUseCase({ exerciseRepository: a.repo, now: () => new Date(DEPOIS) })
      .execute({ id: 'meu', name: 'Remada Nova', groupMuscles: ['Ombros'], category: 'Editada', mediaOnline: 'https://x/novo.mp4' });
    await a.sincronizar();

    await b.atualizarApp(); // B ainda tem a cópia velha
    await estabilizar();

    expect(servidor.linha('meu')).toMatchObject({
      name: 'Remada Nova (2)', category: 'Editada', groupMuscle: 'Ombros', mediaOnline: 'https://x/novo.mp4', updatedAt: '2026-12-02T10:00:00.001Z',
    });
    for (const aparelho of [a, b]) expect(await aparelho.linha()).toMatchObject({ name: 'Remada Nova (2)', category: 'Editada', dirty: 0 });
    expect(await b.pares()).toEqual([['Remada Nova', 'Remada Nova (2)']]);
  });

  it('a exclusão feita em outro aparelho não é desfeita', async () => {
    await a.db.run(`UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [DEPOIS, DEPOIS]);
    await a.sincronizar();

    await b.atualizarApp();
    await estabilizar();

    expect(servidor.linha('meu')?.deletedAt).toBe(DEPOIS);
    expect(await b.linha()).toMatchObject({ deleted_at: DEPOIS, dirty: 0 });
    expect(await b.pares()).toEqual([]);
  });

  it('sem edição em outro lugar, o nome novo vence a própria versão-base e chega ao outro aparelho', async () => {
    await b.atualizarApp();
    await estabilizar();

    expect(servidor.linha('meu')).toMatchObject({ name: 'Remada Nova (2)', updatedAt: '2026-12-01T10:00:00.001Z' });
    expect((await a.linha())?.name).toBe('Remada Nova (2)');
  });
});

it('dois aparelhos que renomeiam sozinhos chegam à mesma linha, sem laço', async () => {
  await a.atualizarApp();
  await b.atualizarApp();
  expect(await a.linha()).toEqual(await b.linha());

  await estabilizar();

  expect(await a.linha()).toEqual({ ...(await b.linha()) });
  expect(await a.linha()).toMatchObject({ name: 'Remada Nova (2)', updated_at: '2026-12-01T10:00:00.001Z', dirty: 0 });
});

describe('exercício do usuário que chega pelo pull com um nome que o catálogo já tem', () => {
  let novo: Aparelho;
  beforeEach(async () => {
    novo = Aparelho.novo(servidor);
    await novo.atualizarApp();
  });

  it('celular novo: ganha o "(2)" com aviso, sobe uma vez e o pull completo repetido não muda nada', async () => {
    await novo.sincronizar();

    expect(await novo.linha()).toMatchObject({ name: 'Remada Nova (2)', dirty: 1, updated_at: '2026-12-01T10:00:00.001Z' });
    expect((await novo.linha('cat-n'))?.name).toBe('Remada Nova');
    expect(await novo.pares()).toEqual([['Remada Nova', 'Remada Nova (2)']]);

    await novo.sincronizar();
    expect(await novo.sincronizar()).toBe(0);
    expect(servidor.linha('meu')?.name).toBe('Remada Nova (2)');
    expect(await novo.pares()).toHaveLength(1);
  });

  it('"(2)" já ocupado por outro exercício do usuário: usa o próximo', async () => {
    await novo.criar('outro', 'remada nova (2)');
    await novo.sincronizar();

    expect((await novo.linha())?.name).toBe('Remada Nova (3)');
    expect((await novo.linha('outro'))?.name).toBe('remada nova (2)');
  });

  it('aviso já dispensado não volta quando o servidor manda de novo o nome antigo, mais novo', async () => {
    await novo.sincronizar();
    await novo.avisos.dispensar(await novo.avisos.pendentes());

    await novo.repo.applyServerRows([{ ...(servidor.linha('meu') as ExerciseSyncRow), name: 'Remada Nova', normalizedName: 'remada nova', category: 'Editada', updatedAt: DEPOIS }]);

    expect(await novo.linha()).toMatchObject({ name: 'Remada Nova (2)', category: 'Editada', dirty: 1 });
    expect(await novo.pares()).toEqual([]);
  });

  it('excluído no servidor: entra excluído, sem subir nem avisar', async () => {
    await novo.repo.applyServerRows([{ ...(servidor.linha('meu') as ExerciseSyncRow), deletedAt: DEPOIS, updatedAt: DEPOIS }]);

    expect(await novo.linha()).toMatchObject({ deleted_at: DEPOIS, updated_at: DEPOIS, dirty: 0 });
    expect(await novo.pares()).toEqual([]);
  });

  it('o do catálogo está excluído aqui: cede o nome, e o do usuário entra como é', async () => {
    await novo.repo.delete('cat-n');
    await novo.sincronizar();

    expect(await novo.linha()).toMatchObject({ name: 'Remada Nova', dirty: 0 });
    expect(await novo.pares()).toEqual([]);
  });
});

describe('a data e o tamanho do nome', () => {
  it('fica no formato do app, 1 ms depois; data nula ou ilegível perde para qualquer edição', () => {
    expect(logoDepoisDe('2026-12-31T23:59:59.999Z')).toBe('2027-01-01T00:00:00.000Z');
    expect(logoDepoisDe(null)).toBe('1970-01-01T00:00:00.000Z');
    expect(logoDepoisDe('x')).toBe('1970-01-01T00:00:00.000Z');
  });

  // A comparação do app e do servidor é de texto, e a API aceita datas que o app não escreve.
  it.each([
    ['2026-12-01T10:00:00Z', '2026-12-01T10:00:01.000Z'],
    ['2026-12-01T10:00Z', '2026-12-01T10:01:00.000Z'],
    ['2026-12-01T10:00:00+03:00', '2026-12-01T10:00:01.000Z'],
    ['2026-12-01T10:00:00-03:00', '2026-12-01T13:00:00.001Z'],
    ['2026-12-01', '2026-12-01T00:00:00.001Z'],
  ])('é sempre maior que a base, também em outro formato: %s', (base, esperada) => {
    expect(logoDepoisDe(base)).toBe(esperada);
    expect(esperada > base).toBe(true);
  });

  it.each([['em uso', null], ['excluído', DEPOIS]])('homônimo do usuário (%s) com nome de 252 letras continua dentro dos 255 da API', async (_caso, deletedAt) => {
    const aparelho = Aparelho.novo(new Servidor());
    const longo = 'r'.repeat(252);
    await aparelho.criar('meu', longo);
    await aparelho.db.run(`UPDATE exercises SET deleted_at = ? WHERE id = 'meu'`, [deletedAt]);

    await aparelho.repo.applyServerRows([{ ...(servidor.linha('meu') as ExerciseSyncRow), id: 'outro', name: longo, normalizedName: longo }]);

    const [enviada] = await aparelho.repo.getDirty();
    expect(enviada).toMatchObject({ id: 'meu', name: `${'r'.repeat(249)} (meu)`, normalizedName: `${'r'.repeat(249)} (meu)`, deletedAt });
    expect((await aparelho.linha('outro'))?.name).toBe(longo);
  });

  it('nome perto do limite de 255 da API perde o fim, não o sufixo, e continua único', async () => {
    const aparelho = Aparelho.novo(new Servidor());
    const longo = 'r'.repeat(253);
    await aparelho.criar('meu', longo);
    await aparelho.criar('outro', `${'r'.repeat(251)} (2)`);

    await aparelho.repo.applyServerRows([{
      ...(servidor.linha('meu') as ExerciseSyncRow), id: 'cat-l', name: longo, normalizedName: longo, isCustom: false, catalogVersion: 9,
    }]);

    expect((await aparelho.linha())?.name).toBe(`${'r'.repeat(251)} (3)`);
    for (const r of await aparelho.repo.getDirty()) {
      expect(r.name.length).toBeLessThanOrEqual(255);
      expect(r.normalizedName.length).toBeLessThanOrEqual(255);
    }
  });
});
