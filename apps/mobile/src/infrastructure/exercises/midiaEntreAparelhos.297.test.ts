import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BaixarMidiaExercicioUseCase } from '../../application/exercises/use-cases/BaixarMidiaExercicioUseCase';
import { BaixarTodasMidiasUseCase } from '../../application/exercises/use-cases/BaixarTodasMidiasUseCase';
import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { migrations } from '../persistence/sqlite/migrations';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { discoDeMidias } from './midiaProvisoria';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * #297: o arquivo de mídia nunca viaja, só o caminho dele. `media_local` é o que a conta guarda, e passa pelo aparelho
 * sem ser interpretado; `arquivo_local` é o arquivo daqui. O servidor repete a regra de `apps/api/src/sync/lww.ts`: a
 * linha mais nova vence, inteira. O disco é falso, um por aparelho; o resto é de verdade.
 */

const disco = vi.hoisted(() => {
  const atual = { arquivos: new Set<string>(), ilegivel: false, linkMorto: '', duranteODownload: async () => undefined as void };
  const juntar = (partes: unknown[]) => partes
    .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/+$/, '')).join('/');
  class File {
    uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get exists() { return atual.arquivos.has(this.uri); }
    delete() { atual.arquivos.delete(this.uri); }
    async move(destino: File) {
      atual.arquivos.delete(this.uri);
      this.uri = destino.uri;
      atual.arquivos.add(this.uri);
    }
    static async downloadFileAsync(url: string, pasta: { uri: string }) {
      if (url === atual.linkMorto) throw new Error('404');
      const arquivo = new File(pasta.uri, url.split('/').pop()!);
      atual.arquivos.add(arquivo.uri);
      await atual.duranteODownload();
      return arquivo;
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    list() {
      if (atual.ilegivel) throw new Error('sem acesso');
      return [...atual.arquivos].map((uri) => new File(uri));
    }
  }
  return { atual, File, Directory };
});
vi.mock('expo-file-system', () => ({ File: disco.File, Directory: disco.Directory, Paths: { document: 'file:///documents' } }));

const PASTA = 'file:///documents/exercises';
const ANTIGA = `${PASTA}/meu_local.mp4`;
const NOVA = `${PASTA}/meu_local-1000-a.mp4`;
const BAIXADA = `${PASTA}/meu.mp4`;
const URL_1 = 'https://cdn.example.com/remada.mp4';
const URL_2 = 'https://cdn.example.com/outra.mp4';
const dia = (n: number) => `2026-12-0${n}T10:00:00.000Z`;

class Servidor {
  readonly linhas = new Map<string, ExerciseSyncRow>();
  trocar(enviadas: ExerciseSyncRow[]): ExerciseSyncRow[] {
    for (const e of enviadas) {
      const guardada = this.linhas.get(e.id);
      if (!guardada || e.updatedAt >= guardada.updatedAt) this.linhas.set(e.id, structuredClone(e));
    }
    return [...this.linhas.values()].map((l) => structuredClone(l));
  }
}

interface Linha {
  name: string; media_online: string | null; media_local: string | null; arquivo_local: string | null; arquivo_local_origem: string | null;
  updated_at: string; deleted_at: string | null; dirty: number;
}

class Aparelho {
  readonly disco = new Set<string>();
  readonly repo: SQLiteExerciseRepository;
  constructor(private readonly servidor: Servidor, readonly db: SQLiteDatabaseClient = createTestDatabase()) {
    this.repo = new SQLiteExerciseRepository(db, undefined, discoDeMidias);
  }

  usar() { disco.atual.arquivos = this.disco; }

  /** Como fica depois de criado pela pessoa aqui: o arquivo escolhido está no disco e nos dois campos. */
  async criar(id: string, nome: string, { arquivo = null as string | null, url = null as string | null, dirty = 1 } = {}) {
    if (arquivo) this.disco.add(arquivo);
    await this.db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_online, media_local, arquivo_local, created_at, updated_at, dirty)
       VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, ?, ?, ?, ?, ?, ?)`,
      [id, nome, nome.toLowerCase(), url, arquivo, arquivo, dia(1), dia(1), dirty]);
  }

  /** A edição de verdade, pelo caso de uso do formulário. `midia` ausente = a pessoa não mexeu nela. */
  async editar(em: string, mudanca: { name?: string; mediaOnline?: string; midia?: string | null }) {
    const aberto = (await this.repo.findById('meu'))!.toPrimitives();
    const { midia, ...resto } = mudanca;
    if (midia) this.disco.add(midia);
    await new UpdateExerciseUseCase({ exerciseRepository: this.repo, now: () => new Date(em) }).execute({
      id: 'meu', name: aberto.name, groupMuscles: aberto.groupMuscles, category: aberto.category,
      mediaOnline: aberto.mediaOnline ?? undefined, ...resto,
      mediaLocal: (midia === undefined ? aberto.mediaLocal : midia) ?? undefined, aberto, midiaLocalEscolhida: Boolean(midia),
    });
    if (midia !== undefined && aberto.mediaLocal) this.disco.delete(aberto.mediaLocal);
  }

  async sincronizar() {
    this.usar();
    const recebidas = this.servidor.trocar(await this.repo.getDirty());
    await this.db.withTransaction(() => this.repo.applyServerRows(recebidas));
  }

  reparar() {
    this.usar();
    return this.repo.repararArquivosLocais();
  }

  /** O que o app faz sozinho pouco depois de abrir. */
  async baixarPendentes() {
    this.usar();
    await this.db.run(`UPDATE exercises SET media_online = NULL WHERE is_custom = 0`);
    const baixarMidia = new BaixarMidiaExercicioUseCase({ exerciseRepository: this.repo });
    await new BaixarTodasMidiasUseCase({ exerciseRepository: this.repo, baixarMidia }).execute();
  }

  async midia(id = 'meu') { return (await this.repo.findById(id))?.toPrimitives().mediaLocal ?? null; }

  linha(id = 'meu') {
    return this.db.getFirst<Linha>(
      `SELECT name, media_online, media_local, arquivo_local, arquivo_local_origem, updated_at, deleted_at, dirty FROM exercises WHERE id = ?`, [id]);
  }
}

/** Um aparelho na versão anterior do app: o que recebe da conta substitui a linha, e mostra `media_local`. */
class AparelhoAntigo {
  readonly disco = new Set<string>();
  readonly linhas = new Map<string, { linha: ExerciseSyncRow; dirty: boolean }>();
  constructor(private readonly servidor: Servidor) {}

  sincronizar() {
    const enviadas = [...this.linhas.values()].filter((l) => l.dirty).map((l) => l.linha);
    for (const r of this.servidor.trocar(enviadas)) {
      const local = this.linhas.get(r.id);
      if (!local?.dirty || r.updatedAt >= local.linha.updatedAt) this.linhas.set(r.id, { linha: r, dirty: false });
    }
  }

  midia(id = 'meu') {
    const caminho = this.linhas.get(id)?.linha.mediaLocal ?? null;
    return caminho && this.disco.has(caminho) ? caminho : null;
  }
}

const DO_ANTIGO: ExerciseSyncRow = {
  id: 'meu', name: 'Remada', normalizedName: 'remada', groupMuscle: 'Costas', category: 'Isolado', equipment: null, loadUnit: 'kg',
  isCustom: true, mediaOnline: null, mediaLocal: ANTIGA, musculoAlvo: null, movementPattern: null, stabilizers: null,
  executionType: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0,
  trackingType: 'reps_load', createdAt: dia(1), updatedAt: dia(1), deletedAt: null,
};

let servidor: Servidor;
let a: Aparelho;
let b: Aparelho;
beforeEach(() => {
  Object.assign(disco.atual, { ilegivel: false, linkMorto: '', duranteODownload: async () => undefined });
  servidor = new Servidor();
  a = new Aparelho(servidor);
  b = new Aparelho(servidor);
});

describe('N1: convivência com um aparelho na versão anterior, que tem um vídeo da galeria', () => {
  let antigo: AparelhoAntigo;
  beforeEach(() => {
    antigo = new AparelhoAntigo(servidor);
    antigo.disco.add(ANTIGA);
    antigo.linhas.set('meu', { linha: DO_ANTIGO, dirty: true });
    antigo.sincronizar();
  });

  it.each([
    ['exercício novo para B', async () => undefined],
    ['exercício que B já conhecia', () => b.criar('meu', 'Remada', { dirty: 0 })],
    ['exercício de que B tem outro vídeo', () => b.criar('meu', 'Remada', { arquivo: NOVA, dirty: 0 })],
  ])('%s: B muda só o nome, e o vídeo do outro continua', async (_caso, preparar) => {
    await preparar();
    const antes = await b.midia();
    await b.sincronizar();
    await b.reparar();
    await b.baixarPendentes();
    expect(await b.midia()).toBe(antes);
    expect((await b.linha())?.media_local).toBe(ANTIGA); // como veio

    await b.editar(dia(2), { name: 'Remada B' });
    await b.sincronizar();
    antigo.sincronizar();
    expect(antigo.linhas.get('meu')?.linha).toMatchObject({ name: 'Remada B', mediaLocal: ANTIGA });
    expect(antigo.midia()).toBe(ANTIGA);
    expect(await b.midia()).toBe(antes);
  });
});

describe('cada aparelho com o seu arquivo', () => {
  beforeEach(async () => {
    for (const aparelho of [a, b]) {
      await aparelho.criar('meu', 'Remada', { arquivo: ANTIGA });
      await aparelho.sincronizar();
      await aparelho.reparar();
    }
  });

  it('S1: A troca o vídeo e B recebe a edição sem perder o dele', async () => {
    await a.editar(dia(2), { name: 'Remada A', midia: NOVA });
    await a.sincronizar();
    await b.sincronizar();
    await b.reparar();
    expect(await b.linha()).toMatchObject({ name: 'Remada A', media_local: NOVA, arquivo_local: ANTIGA, dirty: 0 });
    expect(await b.midia()).toBe(ANTIGA);
    expect(await a.midia()).toBe(NOVA);
  });

  it('S2: B, sem ter recebido a troca, edita o nome e vence; A continua com o vídeo novo', async () => {
    await a.editar(dia(2), { midia: NOVA });
    await a.sincronizar();
    await b.editar(dia(3), { name: 'Remada B' });
    await b.sincronizar();
    await a.sincronizar();
    await a.reparar();
    expect(await a.linha()).toMatchObject({ name: 'Remada B', arquivo_local: NOVA, dirty: 0 });
    expect(a.disco.has(NOVA)).toBe(true);
  });

  it('remover num aparelho não remove no outro', async () => {
    await a.editar(dia(2), { midia: null });
    expect(await a.linha()).toMatchObject({ media_local: null, arquivo_local: null, dirty: 1 });
    await a.sincronizar();
    await b.sincronizar();
    await b.reparar();
    expect(await b.midia()).toBe(ANTIGA);
    expect(await b.linha()).toMatchObject({ media_local: null, updated_at: dia(2), dirty: 0 });
    await a.reparar();
    expect(await a.midia()).toBeNull();
  });
});

describe('o download automático não é uma edição', () => {
  beforeEach(async () => {
    await a.criar('meu', 'Remada', { arquivo: BAIXADA, url: URL_1 });
    await a.sincronizar();
    await b.sincronizar();
  });

  it('B baixa a mídia e não tem nada para enviar', async () => {
    await b.baixarPendentes();
    expect(await b.midia()).toBe(BAIXADA);
    expect(await b.linha()).toMatchObject({ arquivo_local: BAIXADA, arquivo_local_origem: URL_1, updated_at: dia(1), dirty: 0 });
    expect(await b.repo.getDirty()).toEqual([]);
    expect(await b.repo.listComMidiaPendente()).toEqual([]);
  });

  it('com uma edição por enviar, o download não a dá como enviada nem muda a data dela', async () => {
    await b.editar(dia(2), { name: 'Remada B' });
    await b.baixarPendentes();
    expect(await b.linha()).toMatchObject({ name: 'Remada B', arquivo_local: BAIXADA, media_local: BAIXADA, updated_at: dia(2), dirty: 1 });
  });

  it('a edição feita sem internet em A vence o download feito depois em B', async () => {
    await a.editar(dia(2), { name: 'Remada A' });
    await b.baixarPendentes();
    await b.sincronizar();
    await a.sincronizar();
    await b.sincronizar();
    for (const aparelho of [a, b]) {
      expect(await aparelho.linha()).toMatchObject({ name: 'Remada A', arquivo_local: BAIXADA, updated_at: dia(2), dirty: 0 });
    }
  });

  it('a exclusão feita sem internet em A não é desfeita pelo download em B', async () => {
    await a.db.run(`UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = 'meu'`, [dia(2), dia(2)]);
    await b.baixarPendentes();
    await b.sincronizar();
    await a.sincronizar();
    await b.sincronizar();
    for (const aparelho of [a, b]) expect(await aparelho.linha()).toMatchObject({ deleted_at: dia(2), dirty: 0 });
  });

  it('N2: a URL trocada em A faz B baixar a nova e apagar a antiga', async () => {
    await b.baixarPendentes();
    await a.editar(dia(2), { mediaOnline: URL_2 });
    await a.sincronizar();
    await b.sincronizar();
    expect(await b.midia()).toBeNull(); // a da URL anterior já não vale
    await b.baixarPendentes();
    expect(await b.linha()).toMatchObject({ arquivo_local_origem: URL_2, updated_at: dia(2), dirty: 0 });
    expect([...b.disco]).toEqual([await b.midia()]);
  });

  it('N2: baixar a nova antes de qualquer reparo também apaga a antiga, e só depois de gravar', async () => {
    await b.baixarPendentes();
    await b.db.run(`UPDATE exercises SET media_online = ? WHERE id = 'meu'`, [URL_2]);
    disco.atual.duranteODownload = async () => { expect(b.disco.has(BAIXADA)).toBe(true); };
    await new BaixarMidiaExercicioUseCase({ exerciseRepository: b.repo }).execute('meu');
    expect(await b.midia()).toMatch(/\/meu_baixada-\d+-[a-z0-9]+\.mp4$/);
    expect([...b.disco]).toEqual([await b.midia()]);
  });

  it('N2: o arquivo da URL antiga que outro exercício usa não é apagado', async () => {
    await b.baixarPendentes();
    await b.criar('outro', 'Outro', { arquivo: BAIXADA, dirty: 0 });
    await b.db.run(`UPDATE exercises SET media_online = ? WHERE id = 'meu'`, [URL_2]);
    await b.baixarPendentes();
    expect(await b.linha()).toMatchObject({ arquivo_local_origem: URL_2 });
    expect(await b.midia('outro')).toBe(BAIXADA);
    expect(b.disco.has(BAIXADA)).toBe(true);
  });

  it('N2: a mídia da galeria não é descartada pela troca da URL', async () => {
    await b.editar(dia(2), { midia: NOVA });
    await b.editar(dia(3), { mediaOnline: URL_2 });
    await b.baixarPendentes();
    expect(await b.midia()).toBe(NOVA);
    expect([...b.disco]).toEqual([NOVA]);
  });

  it.each([
    ['a URL mudou', () => b.db.run(`UPDATE exercises SET media_online = ? WHERE id = 'meu'`, [URL_2]), null, []],
    ['o exercício foi excluído', () => b.db.run(`UPDATE exercises SET deleted_at = ? WHERE id = 'meu'`, [dia(2)]), null, []],
    ['a pessoa escolheu um arquivo', () => b.editar(dia(2), { midia: NOVA }), NOVA, [NOVA]],
  ])('N5: %s durante o download: o baixado não entra e sai do disco', async (_caso, mudar, arquivo, noDisco) => {
    disco.atual.duranteODownload = async () => { disco.atual.duranteODownload = async () => undefined; await mudar(); };
    b.usar();
    await expect(new BaixarMidiaExercicioUseCase({ exerciseRepository: b.repo }).execute('meu')).rejects.toThrow('mudou durante');
    expect((await b.linha())?.arquivo_local).toBe(arquivo);
    expect([...b.disco]).toEqual(noDisco);
  });

  it('N5: o recusado que outro exercício usa fica', async () => {
    await b.criar('outro', 'Outro', { arquivo: BAIXADA, dirty: 0 });
    expect(await b.repo.gravarMidiaBaixada('meu', URL_2, BAIXADA)).toEqual({ gravada: false, descartar: null });
  });
});

describe('mudar o link não apaga o arquivo baixado enquanto não há outro no lugar', () => {
  beforeEach(async () => {
    await a.criar('meu', 'Remada', { url: URL_1 });
    await a.sincronizar();
    await b.sincronizar();
    for (const aparelho of [a, b]) {
      await aparelho.baixarPendentes();
      expect(await aparelho.linha()).toMatchObject({ arquivo_local: BAIXADA, arquivo_local_origem: URL_1 });
    }
  });

  /** A muda o link, os dois recebem e cada um faz o que faz sozinho ao abrir: reparo e download. */
  const mudarLink = async (em: string, mediaOnline: string) => {
    await a.editar(em, { mediaOnline });
    await a.sincronizar();
    await b.sincronizar();
    expect((await b.linha())?.media_online).toBe(mediaOnline || null);
    for (const aparelho of [a, b]) {
      await aparelho.reparar();
      await aparelho.baixarPendentes();
    }
  };
  const esperarNosDois = async (exibida: string | null) => {
    for (const aparelho of [a, b]) {
      expect(await aparelho.midia()).toBe(exibida);
      expect([...aparelho.disco]).toEqual([BAIXADA]);
      expect((await aparelho.linha())?.dirty).toBe(0);
    }
  };

  it('link apagado: a mídia continua aparecendo nos dois', async () => {
    await mudarLink(dia(2), '');
    await esperarNosDois(BAIXADA);
  });

  it.each([
    ['YouTube', 'https://youtube.com/watch?v=abc'],
    ['link morto', URL_2],
  ])('%s: o arquivo fica no disco sem ser exibido, e volta com o link original', async (_caso, link) => {
    disco.atual.linkMorto = URL_2;
    await mudarLink(dia(2), link);
    await esperarNosDois(null);
    await mudarLink(dia(3), URL_1);
    await esperarNosDois(BAIXADA);
  });

  it('o link morto volta a funcionar: só então o antigo sai', async () => {
    disco.atual.linkMorto = URL_2;
    await mudarLink(dia(2), URL_2);
    disco.atual.linkMorto = '';
    for (const aparelho of [a, b]) {
      await aparelho.baixarPendentes();
      expect(await aparelho.linha()).toMatchObject({ arquivo_local_origem: URL_2 });
      expect(aparelho.disco.has(BAIXADA)).toBe(false);
      expect([...aparelho.disco]).toEqual([await aparelho.midia()]);
    }
  });
});

describe('reparo: o arquivo gravado não existe aqui', () => {
  const gravar = (arquivo: string | null, origem: string | null = null) => b.db.run(
    `UPDATE exercises SET arquivo_local = ?, arquivo_local_origem = ?, media_online = ? WHERE id = 'meu'`, [arquivo, origem, origem]);
  beforeEach(async () => {
    await b.criar('meu', 'Remada', { dirty: 0 });
    await b.reparar(); // a procura única depois da migração já passou
  });

  it.each([
    ['S3: o da última troca', [`${PASTA}/meu_local-99-b.mp4`, NOVA], NOVA],
    ['N3: o de nome simples', [BAIXADA], BAIXADA],
    ['o da galeria antes do baixado', [BAIXADA, `${PASTA}/meu_baixada-5000-c.mp4`, ANTIGA], ANTIGA],
    ['nenhum: fica vazio', [`${PASTA}/meu2_local.mp4`, `${PASTA}/meu_local.mp4.provisorio-1-a.mp4`], null],
  ])('%s', async (_caso, arquivos, esperado) => {
    for (const uri of arquivos) b.disco.add(uri);
    await gravar(`${PASTA}/meu_local-5-x.mp4`);
    expect(await b.reparar()).toEqual(esperado ? [esperado] : []);
    expect(await b.linha()).toMatchObject({ arquivo_local: esperado, updated_at: dia(1), dirty: 0 });
    expect([...b.disco].sort()).toEqual([...arquivos].sort());
    expect(await b.reparar()).toEqual([]);
  });

  it('o baixado que sumiu volta a ser pendente de download', async () => {
    await gravar(BAIXADA, URL_1);
    await b.reparar();
    expect(await b.repo.listComMidiaPendente()).toContainEqual({ id: 'meu', mediaOnline: URL_1 });
  });

  it('religado a um da galeria, deixa de depender da URL', async () => {
    b.disco.add(ANTIGA);
    await gravar(BAIXADA, URL_1);
    await b.reparar();
    expect(await b.linha()).toMatchObject({ arquivo_local: ANTIGA, arquivo_local_origem: null });
  });

  it('o caminho da conta leva a um arquivo daqui: volta a apontar para ele, menos se é de outro exercício', async () => {
    b.disco.add(ANTIGA);
    await b.db.run(`UPDATE exercises SET media_local = ? WHERE id = 'meu'`, [ANTIGA]);
    await b.criar('outro', 'Outro', { arquivo: ANTIGA, dirty: 0 });
    await b.reparar();
    expect(await b.midia()).toBeNull();
    await b.db.run(`DELETE FROM exercises WHERE id = 'outro'`);
    await b.reparar();
    expect(await b.midia()).toBe(ANTIGA);
  });

  it('a pasta não pôde ser lida: nada muda, e quem chamou fica sabendo', async () => {
    await gravar(ANTIGA);
    disco.atual.ilegivel = true;
    await expect(b.reparar()).rejects.toThrow('não pôde ser lida');
    expect((await b.linha())?.arquivo_local).toBe(ANTIGA);
  });

  it.each([
    ['um download termina', ANTIGA, NOVA, ANTIGA],
    ['a pessoa remove a mídia', null, null, null],
  ])('%s entre a leitura e a correção: a correção não entra', async (_caso, antes, arquivoDepois, daContaDepois) => {
    await b.db.run(`UPDATE exercises SET arquivo_local = ?, media_local = ? WHERE id = 'meu'`, [antes, `${PASTA}/meu_local-7-z.mp4`]);
    if (antes) await b.db.run(`UPDATE exercises SET media_local = ? WHERE id = 'meu'`, [daContaDepois]);
    b.disco.add(`${PASTA}/meu_local-7-z.mp4`);
    const lerTudo = b.db.getAll.bind(b.db);
    vi.spyOn(b.db, 'getAll').mockImplementationOnce(async (...args) => {
      const linhas = await lerTudo(...args);
      await b.db.run(`UPDATE exercises SET arquivo_local = ?, media_local = ? WHERE id = 'meu'`, [arquivoDepois, daContaDepois]);
      return linhas as never;
    });
    expect(await b.reparar()).toEqual([]);
    expect(await b.midia()).toBe(arquivoDepois);
  });
});

describe('migração de um banco da versão anterior', () => {
  const anterior = async (linhas: [id: string, midia: string | null][], arquivos: string[]) => {
    const db = createTestDatabaseAtVersion(migrations.length - 1);
    for (const [id, midia] of linhas) {
      await db.run(
        `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_local, created_at, updated_at, dirty)
         VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, ?, ?, ?, 0)`, [id, `Ex ${id}`, `ex ${id}`, midia, dia(1), dia(1)]);
    }
    await db.exec(migrations.at(-1)!);
    const aparelho = new Aparelho(servidor, db);
    for (const uri of arquivos) aparelho.disco.add(uri);
    return aparelho;
  };

  it('mostra a mesma mídia já antes do reparo, e o que a conta guarda não muda', async () => {
    const c = await anterior([['meu', ANTIGA], ['pacote', 'COSTAS/remada.gif']], [ANTIGA]);
    expect(await c.midia()).toBe(ANTIGA);
    await c.reparar();
    expect(await c.midia()).toBe(ANTIGA);
    expect(await c.midia('pacote')).toBe('COSTAS/remada.gif');
    expect(await c.linha('pacote')).toMatchObject({ arquivo_local: null });
    expect(await c.linha()).toMatchObject({ media_local: ANTIGA, updated_at: dia(1), dirty: 0 });
  });

  it('o caminho de outro aparelho deixa de ser mostrado, e continua guardado como veio', async () => {
    const c = await anterior([['meu', NOVA]], []);
    await c.reparar();
    expect(await c.linha()).toMatchObject({ media_local: NOVA, arquivo_local: null, dirty: 0 });
  });

  it('religa quem já perdeu o caminho, só quando não há dúvida', async () => {
    const arquivos = [
      ANTIGA, `${PASTA}/dois_local.mp4`, `${PASTA}/dois_local-9-a.mp4`, `${PASTA}/usada.mp4`, `${PASTA}/pacote.mp4`,
      `${PASTA}/rascunho_local.mp4.provisorio-1-a.mp4`,
    ];
    const c = await anterior([
      ['meu', null], ['dois', null], ['usada', null], ['dono', `${PASTA}/usada.mp4`], ['pacote', 'COSTAS/remada.gif'], ['rascunho', null],
    ], arquivos);
    expect(await c.reparar()).toEqual([ANTIGA]);
    expect(await c.linha()).toMatchObject({ media_local: null, arquivo_local: ANTIGA, updated_at: dia(1), dirty: 0 });
    for (const id of ['dois', 'usada', 'rascunho']) expect([id, await c.midia(id)]).toEqual([id, null]);
    expect(await c.midia('pacote')).toBe('COSTAS/remada.gif');
    expect([...c.disco].sort()).toEqual(arquivos.sort());
  });

  it('essa procura acontece uma vez: um arquivo que sobrou de uma remoção feita depois não volta', async () => {
    const c = await anterior([['meu', ANTIGA]], [ANTIGA]);
    await c.reparar();
    await c.editar(dia(2), { midia: null });
    c.disco.add(ANTIGA); // o app fechou antes de apagar
    expect(await c.reparar()).toEqual([]);
    expect(await c.midia()).toBeNull();
  });

  it('com a pasta ilegível, a procura fica para a próxima', async () => {
    const c = await anterior([['meu', null]], [ANTIGA]);
    disco.atual.ilegivel = true;
    await expect(c.reparar()).rejects.toThrow('não pôde ser lida');
    disco.atual.ilegivel = false;
    expect(await c.reparar()).toEqual([ANTIGA]);
  });
});
