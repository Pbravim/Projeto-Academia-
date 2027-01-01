import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BaixarMidiaExercicioUseCase } from '../../application/exercises/use-cases/BaixarMidiaExercicioUseCase';
import { BaixarTodasMidiasUseCase } from '../../application/exercises/use-cases/BaixarTodasMidiasUseCase';
import { createTestDatabase } from '../../test/db-setup';

import { midiaNoAparelho } from './midiaProvisoria';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * #297: o arquivo de mídia nunca viaja, só o caminho dele. Cada troca tem um nome novo, que só existe no aparelho
 * que trocou. O servidor daqui repete a regra de `apps/api/src/sync/lww.ts`: a linha mais nova vence, inteira.
 * O disco é falso, um por aparelho; as regras de mídia, o download e o repositório são os de verdade.
 */

const disco = vi.hoisted(() => {
  const atual = { arquivos: new Set<string>() };
  const juntar = (partes: unknown[]) => partes
    .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/+$/, '')).join('/');
  class File {
    uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get exists() { return atual.arquivos.has(this.uri); }
    async move(destino: File) {
      atual.arquivos.delete(this.uri);
      this.uri = destino.uri;
      atual.arquivos.add(this.uri);
    }
    static async downloadFileAsync(url: string, pasta: { uri: string }) {
      const arquivo = new File(pasta.uri, url.split('/').pop()!);
      atual.arquivos.add(arquivo.uri);
      return arquivo;
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    list() { return [...atual.arquivos].map((uri) => new File(uri)); }
  }
  return { atual, File, Directory };
});
vi.mock('expo-file-system', () => ({ File: disco.File, Directory: disco.Directory, Paths: { document: 'file:///documents' } }));

const PASTA = 'file:///documents/exercises';
const ANTIGA = `${PASTA}/meu_local.mp4`;
const NOVA = `${PASTA}/meu_local-1000-a.mp4`;
const BAIXADA = `${PASTA}/meu.mp4`;
const URL = 'https://cdn.example.com/remada.mp4';
const dia = (n: number) => `2026-12-0${n}T10:00:00.000Z`;

class Servidor {
  readonly linhas = new Map<string, ExerciseSyncRow>();
  trocar(enviadas: ExerciseSyncRow[]): ExerciseSyncRow[] {
    for (const e of enviadas) {
      const guardada = this.linhas.get(e.id);
      if (!guardada || e.updatedAt >= guardada.updatedAt) this.linhas.set(e.id, e);
    }
    return [...this.linhas.values()];
  }
}

class Aparelho {
  readonly disco = new Set<string>();
  readonly db = createTestDatabase();
  readonly repo = new SQLiteExerciseRepository(this.db, undefined, midiaNoAparelho);
  constructor(private readonly servidor: Servidor) {}

  criar(id: string, nome: string, midia: string | null, { em = dia(1), dirty = 1, url = null as string | null } = {}) {
    return this.db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_online, media_local, created_at, updated_at, dirty)
       VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, ?, ?, ?, ?, ?)`, [id, nome, nome.toLowerCase(), url, midia, dia(1), em, dirty]);
  }

  /** Como o formulário: o arquivo novo entra, o banco passa a apontar para ele e o antigo sai. */
  async trocarMidia(de: string, para: string, em: string) {
    this.disco.add(para);
    await this.db.run(`UPDATE exercises SET media_local = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [para, em]);
    this.disco.delete(de);
  }

  renomear(nome: string, em: string) {
    return this.db.run(`UPDATE exercises SET name = ?, normalized_name = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [nome, nome.toLowerCase(), em]);
  }

  excluir(em: string) {
    return this.db.run(`UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [em, em]);
  }

  async sincronizar() {
    disco.atual.arquivos = this.disco;
    const recebidas = this.servidor.trocar(await this.repo.getDirty());
    await this.db.withTransaction(() => this.repo.applyServerRows(recebidas));
  }

  /** O que o app faz sozinho pouco depois de abrir. */
  async baixarPendentes() {
    disco.atual.arquivos = this.disco;
    await this.db.run(`UPDATE exercises SET media_online = NULL WHERE id NOT IN ('meu', 'outro')`);
    const baixarMidia = new BaixarMidiaExercicioUseCase({ exerciseRepository: this.repo });
    await new BaixarTodasMidiasUseCase({ exerciseRepository: this.repo, baixarMidia }).execute();
  }

  linha(id = 'meu') {
    return this.db.getFirst<{ name: string; media_local: string | null; updated_at: string; deleted_at: string | null; dirty: number }>(
      'SELECT name, media_local, updated_at, deleted_at, dirty FROM exercises WHERE id = ?', [id]);
  }
}

let servidor: Servidor;
let a: Aparelho;
let b: Aparelho;
beforeEach(() => {
  servidor = new Servidor();
  a = new Aparelho(servidor);
  b = new Aparelho(servidor);
});

describe('cada aparelho com o seu arquivo', () => {
  beforeEach(async () => {
    for (const aparelho of [a, b]) {
      aparelho.disco.add(ANTIGA);
      await aparelho.criar('meu', 'Remada', ANTIGA);
      await aparelho.sincronizar();
    }
  });

  it('S1: A troca o vídeo e B recebe a edição sem perder o dele', async () => {
    await a.trocarMidia(ANTIGA, NOVA, dia(2));
    await a.renomear('Remada A', dia(2));
    await a.sincronizar();
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ name: 'Remada A', media_local: ANTIGA, dirty: 0 });
    expect(await a.linha()).toMatchObject({ media_local: NOVA });
  });

  it('S2: B, sem ter recebido a troca, edita o nome e vence; A continua com o vídeo novo', async () => {
    await a.trocarMidia(ANTIGA, NOVA, dia(2));
    await a.sincronizar();
    await b.renomear('Remada B', dia(3));
    await b.sincronizar();
    await a.sincronizar();
    expect(await a.linha()).toMatchObject({ name: 'Remada B', media_local: NOVA, dirty: 0 });
    expect(a.disco.has(NOVA)).toBe(true);
  });

  it('remover num aparelho não remove no outro', async () => {
    await a.db.run(`UPDATE exercises SET media_local = NULL, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [dia(2)]);
    await a.sincronizar();
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ media_local: ANTIGA, updated_at: dia(2) });
  });

  it('backup restaurado depois de uma troca, e o sync chega antes de abrir o catálogo: fica com o arquivo que há', async () => {
    b.disco.clear();
    b.disco.add(NOVA);
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ media_local: NOVA, updated_at: dia(1), dirty: 0 });
  });
});

describe('aparelho sem arquivo para o exercício', () => {
  beforeEach(async () => {
    a.disco.add(NOVA);
    await a.criar('meu', 'Remada', NOVA);
    await a.sincronizar();
  });

  it.each([
    ['exercício que ele não conhecia', async () => undefined],
    ['exercício que ele tinha sem mídia', () => b.criar('meu', 'Antes', null, { dirty: 0 })],
    ['exercício com um caminho que já não levava a nada', () => b.criar('meu', 'Antes', ANTIGA, { dirty: 0 })],
    ['homônimo de outro exercício dele', () => b.criar('outro', 'Remada', null)],
  ])('%s: o caminho do outro aparelho não entra', async (_caso, preparar) => {
    await preparar();
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ name: 'Remada', media_local: null });
  });

  it('a mídia do pacote não dá lugar a um arquivo que só existe no outro', async () => {
    await b.criar('meu', 'Antes', 'COSTAS/remada.gif', { dirty: 0 });
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ name: 'Remada', media_local: 'COSTAS/remada.gif' });
  });

  it('o banco perdeu o caminho, mas o arquivo está aqui: volta a apontar para ele', async () => {
    b.disco.add(NOVA);
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ media_local: NOVA });
  });

  it('repositório montado sem acesso ao disco: nada de fora entra, e o que está gravado fica', async () => {
    const semDisco = new SQLiteExerciseRepository(b.db);
    await semDisco.applyServerRows([...servidor.linhas.values()]);
    expect(await b.linha()).toMatchObject({ name: 'Remada', media_local: null });

    await b.db.run(`UPDATE exercises SET media_local = ? WHERE id = 'meu'`, [ANTIGA]);
    await semDisco.applyServerRows([...servidor.linhas.values()]);
    expect(await b.linha()).toMatchObject({ media_local: ANTIGA });
  });
});

describe('o download automático não é uma edição', () => {
  beforeEach(async () => {
    a.disco.add(BAIXADA);
    await a.criar('meu', 'Remada', BAIXADA, { url: URL });
    await a.sincronizar();
    await b.sincronizar();
  });

  it('B baixa a mídia e não tem nada para enviar', async () => {
    await b.baixarPendentes();
    expect(b.disco.has(BAIXADA)).toBe(true);
    expect(await b.linha()).toMatchObject({ media_local: BAIXADA, updated_at: dia(1), dirty: 0 });
    expect(await b.repo.getDirty()).toEqual([]);
    expect(await b.repo.listComMidiaPendente()).not.toContainEqual(expect.objectContaining({ id: 'meu' }));
  });

  it('a edição feita sem internet em A vence o download feito depois em B', async () => {
    await a.renomear('Remada A', dia(2));
    await b.baixarPendentes();
    await b.sincronizar();
    await a.sincronizar();
    await b.sincronizar();
    for (const aparelho of [a, b]) {
      expect(await aparelho.linha()).toMatchObject({ name: 'Remada A', media_local: BAIXADA, updated_at: dia(2), dirty: 0 });
    }
  });

  it('a exclusão feita sem internet em A não é desfeita pelo download em B', async () => {
    await a.excluir(dia(2));
    await b.baixarPendentes();
    await b.sincronizar();
    await a.sincronizar();
    await b.sincronizar();
    for (const aparelho of [a, b]) expect(await aparelho.linha()).toMatchObject({ deleted_at: dia(2), dirty: 0 });
  });

  it('um caminho quebrado de uma versão anterior é limpo ao receber o exercício, e a mídia é baixada de novo', async () => {
    await b.db.run(`UPDATE exercises SET media_local = ? WHERE id = 'meu'`, [ANTIGA]);
    await b.sincronizar();
    expect(await b.linha()).toMatchObject({ media_local: null });
    await b.baixarPendentes();
    expect(await b.linha()).toMatchObject({ media_local: BAIXADA, updated_at: dia(1), dirty: 0 });
  });

  it.each([
    ['a pessoa escolheu um arquivo', `media_local = '${ANTIGA}'`, ANTIGA],
    ['a URL mudou', `media_online = 'https://cdn.example.com/outra.mp4'`, null],
    ['o exercício foi excluído', `deleted_at = '${dia(2)}'`, null],
  ])('%s durante o download: o arquivo baixado não entra', async (_caso, mudanca, esperada) => {
    await b.db.run(`UPDATE exercises SET ${mudanca} WHERE id = 'meu'`);
    expect(await b.repo.gravarMidiaBaixada('meu', URL, BAIXADA)).toBe(false);
    expect(await b.linha()).toMatchObject({ media_local: esperada });
  });
});

it('corrigir um caminho perdido não conta como edição, e não desfaz uma troca feita nesse meio-tempo', async () => {
  await a.criar('meu', 'Remada', ANTIGA, { dirty: 0 });
  await a.repo.list();
  await a.repo.corrigirMidiaLocal('meu', ANTIGA, NOVA);
  expect(await a.linha()).toEqual({ name: 'Remada', media_local: NOVA, updated_at: dia(1), deleted_at: null, dirty: 0 });
  expect((await a.repo.list()).find((e) => e.toPrimitives().id === 'meu')?.toPrimitives().mediaLocal).toBe(NOVA);

  await a.repo.corrigirMidiaLocal('meu', ANTIGA, `${PASTA}/meu_local-1-z.mp4`);
  expect((await a.linha())?.media_local).toBe(NOVA);
});
