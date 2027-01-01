import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateExerciseUseCase } from '../../application/exercises/use-cases/CreateExerciseUseCase';
import { DeleteExerciseUseCase } from '../../application/exercises/use-cases/DeleteExerciseUseCase';
import { ListExercisesUseCase } from '../../application/exercises/use-cases/ListExercisesUseCase';
import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { Exercise } from '../../domain/exercises/entities/Exercise';
import { discoDeMidias } from '../../infrastructure/exercises/midiaProvisoria';
import { SQLiteExerciseRepository } from '../../infrastructure/exercises/SQLiteExerciseRepository';
import type { SQLiteDatabaseClient } from '../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { createTestDatabase } from '../../test/db-setup';

import { MediaFields } from './components/ExerciseFormFields';
import {
  type ExerciseCatalogControllerDependencies, type ExerciseCatalogControllerState, useExerciseCatalogController,
} from './hooks/useExerciseCatalogController';

/**
 * #297: escolher outra mídia ou tocar em "Remover" não mexe no arquivo gravado antes de salvar.
 * O formulário, o controller, os casos de uso e o banco são os de verdade; só o disco é falso.
 */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);

const disco = vi.hoisted(() => {
  const arquivos = new Map<string, string>();
  /** `leituras`: quantas vezes a pasta ainda pode ser lida antes de falhar uma vez. */
  const falhas = { copy: false, move: false, leituras: Infinity };
  const juntar = (partes: unknown[]) => partes
    .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/+$/, '')).join('/');
  class File {
    uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get exists() { return arquivos.has(this.uri); }
    delete() { if (!arquivos.delete(this.uri)) throw new Error('não existe'); }
    async copy(destino: File) {
      await Promise.resolve();
      arquivos.set(destino.uri, falhas.copy ? 'pela metade' : arquivos.get(this.uri)!);
      if (falhas.copy) throw new Error('disco cheio');
    }
    async move(destino: File) {
      await Promise.resolve();
      if (falhas.move) throw new Error('sem permissão');
      if (!arquivos.has(this.uri)) throw new Error('não existe');
      arquivos.set(destino.uri, arquivos.get(this.uri)!);
      arquivos.delete(this.uri);
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    create() { /* já existe */ }
    list() { if (falhas.leituras-- === 0) throw new Error('sem acesso'); return [...arquivos.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri)); }
  }
  return { arquivos, falhas, File, Directory };
});

const galeria = vi.hoisted(() => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: vi.fn(),
  UIImagePickerControllerQualityType: { Medium: 1 },
}));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  TextInput: host('TextInput'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-file-system', () => ({ File: disco.File, Directory: disco.Directory, Paths: { document: 'file:///documents' } }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => galeria);
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-video', () => ({ createVideoPlayer: vi.fn() }));
vi.mock('../shared/exerciseMedia', () => ({ invalidateMediaCache: vi.fn(), customThumbUri: vi.fn() }));
vi.mock('../shared/theme', async () => {
  const react = await import('react');
  const cores = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(cores), useTheme: () => cores };
});
vi.mock('../shared/i18n', () => ({ useT: () => (k: string) => k, translate: (_l: string, k: string) => k, useLocale: () => 'pt-BR' }));

const PASTA = 'file:///documents/exercises';
const ANTIGA = `${PASTA}/meu_local.mp4`;
const GALERIA = 'file:///cache/ImagePicker/nova.mp4';

let db: SQLiteDatabaseClient;
let repo: SQLiteExerciseRepository;
let logger: { error: ReturnType<typeof vi.fn> };
let tela: ReactTestRenderer;
let estado: ExerciseCatalogControllerState;

const exercicio = (id: string, name: string, mediaLocal: string | null) => Exercise.restore({
  ...Exercise.create({ id, name, groupMuscles: ['Peito'], category: 'Composto', createdAt: new Date('2026-12-01') }).toPrimitives(), mediaLocal,
});
const midiaGravada = async (id = 'meu') => (await repo.findById(id))?.toPrimitives().mediaLocal ?? null;
const naPasta = () => [...disco.arquivos].filter(([uri]) => uri.startsWith(PASTA));
const conteudoGravado = async (id = 'meu') => disco.arquivos.get((await midiaGravada(id)) ?? '');
const esperar = () => act(async () => { await new Promise((r) => { setTimeout(r, 5); }); });

function Formulario({ dependencies }: { dependencies: ExerciseCatalogControllerDependencies }) {
  estado = useExerciseCatalogController(dependencies, vi.fn());
  return createElement(MediaFields, {
    key: estado.editingExerciseId ?? 'novo',
    exercicioId: estado.editingExerciseId, mediaOnline: estado.draft.mediaOnline, mediaLocal: estado.draft.mediaLocal,
    onChangeOnline: (v: string) => estado.onChangeField('mediaOnline', v), onChangeLocal: estado.onChangeMediaLocal,
    emPreparo: estado.midiaEmPreparo, onIniciarPreparo: estado.onIniciarPreparoDaMidia,
  });
}

async function abrirApp() {
  const base = { exerciseRepository: repo, now: () => new Date() };
  const vazio = { deleteByExercicioId: async () => undefined } as never;
  const dependencies = {
    createExercise: new CreateExerciseUseCase({ ...base, idGenerator: () => 'criado' }),
    updateExercise: new UpdateExerciseUseCase(base),
    deleteExercise: new DeleteExerciseUseCase({
      ...base, treinoExercicioRepository: vazio, sessaoExercicioRepository: vazio, serieRegistradaRepository: vazio,
    }),
    listExercises: new ListExercisesUseCase(repo), getUltimasExecucoesValidas: { execute: async () => new Map() },
    exerciseRepository: repo, repararMidias: () => repo.repararArquivosLocais(), logger,
  } as unknown as ExerciseCatalogControllerDependencies;
  await act(async () => { tela = TestRenderer.create(createElement(Formulario, { dependencies })); });
  await esperar();
}

const abrirEdicao = (id = 'meu') => act(async () => { estado.onSelectEdit(estado.exercises.find((e) => e.id === id)!); });
const tocar = async (rotulo: string) => {
  const botao = tela.root.findAllByType('Pressable' as never)
    .find((p) => p.findAllByType('Text' as never).some((t) => t.props.children === rotulo))!;
  await act(async () => { (botao.props as { onPress: () => void }).onPress(); });
  await esperar();
};
const remover = () => tocar('exercises.media.remover');
const escolher = () => tocar('exercises.media.selecionarGaleria');
const cancelar = async () => { await act(async () => { estado.onCancelEdit(); }); await esperar(); };
const salvar = async () => { await act(async () => { await estado.onSubmit(); }); await esperar(); };

beforeEach(async () => {
  disco.arquivos.clear();
  Object.assign(disco.falhas, { copy: false, move: false, leituras: Infinity });
  disco.arquivos.set(ANTIGA, 'antiga');
  disco.arquivos.set(GALERIA, 'nova');
  galeria.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: GALERIA }] });
  logger = { error: vi.fn() };
  db = createTestDatabase();
  repo = new SQLiteExerciseRepository(db, undefined, discoDeMidias);
  await repo.save(exercicio('meu', 'Supino Meu', ANTIGA));
  await repo.save(exercicio('outro', 'Outro', null));
});
afterEach(async () => { await act(async () => { tela.unmount(); }); });

describe('editar', () => {
  beforeEach(async () => { await abrirApp(); await abrirEdicao(); });

  it('remover e cancelar: o arquivo continua lá', async () => {
    await remover();
    await cancelar();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
    expect(await midiaGravada()).toBe(ANTIGA);
  });

  it('trocar por outra de mesma extensão e cancelar: o antigo não é sobrescrito e o provisório some', async () => {
    await remover();
    await escolher();
    expect(disco.arquivos.get(ANTIGA)).toBe('antiga');
    expect(naPasta()).toHaveLength(2);
    await cancelar();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
    expect(await conteudoGravado()).toBe('antiga');
  });

  it('passar direto para outro exercício também descarta só o provisório', async () => {
    await remover();
    await escolher();
    await abrirEdicao('outro');
    await esperar();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
  });

  it('trocar e salvar: fica só o novo, já sem nome de provisório', async () => {
    await remover();
    await escolher();
    await salvar();
    expect(estado.errorMessage).toBeNull();
    expect(naPasta().map(([, conteudo]) => conteudo)).toEqual(['nova']);
    expect(await conteudoGravado()).toBe('nova');
    expect(await midiaGravada()).not.toContain('provisorio');
  });

  const daConta = async () => db.getFirst<{ media_local: string | null; arquivo_local: string | null }>(
    `SELECT media_local, arquivo_local FROM exercises WHERE id = 'meu'`);

  it('remover e salvar: o arquivo antigo é apagado, e a conta fica sabendo', async () => {
    await remover();
    await salvar();
    expect(await midiaGravada()).toBeNull();
    expect(await daConta()).toEqual({ media_local: null, arquivo_local: null });
    expect(naPasta()).toEqual([]);
  });

  it('escolher leva o caminho também para a conta; editar só o nome não mexe no que ela guarda', async () => {
    await remover();
    await escolher();
    await salvar();
    const escolhido = await midiaGravada();
    expect(await daConta()).toEqual({ media_local: escolhido, arquivo_local: escolhido });

    await db.run(`UPDATE exercises SET media_local = 'file:///de-outro-aparelho.mp4' WHERE id = 'meu'`);
    await abrirEdicao();
    await act(async () => { estado.onChangeField('name', 'Supino Novo'); });
    await salvar();
    expect(await daConta()).toEqual({ media_local: 'file:///de-outro-aparelho.mp4', arquivo_local: escolhido });
  });

  it('um download que termina com o formulário aberto não é tomado por uma remoção ao salvar', async () => {
    await abrirEdicao('outro');
    await db.run(`UPDATE exercises SET media_online = 'https://x/a.mp4' WHERE id = 'outro'`);
    const gravar = repo.save.bind(repo);
    vi.spyOn(repo, 'save').mockImplementationOnce(async (...args) => {
      await repo.gravarMidiaBaixada('outro', 'https://x/a.mp4', `${PASTA}/outro.mp4`);
      await gravar(...args);
    });
    await act(async () => { estado.onChangeField('name', 'Outro Nome'); });
    await salvar();
    expect((await repo.findById('outro'))?.toPrimitives()).toMatchObject({ name: 'Outro Nome', mediaLocal: `${PASTA}/outro.mp4` });
  });

  it('salvar sem mexer na mídia não toca no arquivo', async () => {
    await act(async () => { estado.onChangeField('name', 'Supino Novo'); });
    await salvar();
    expect(await midiaGravada()).toBe(ANTIGA);
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
  });

  it('o arquivo antigo que outro exercício também usa não é apagado', async () => {
    await repo.save(exercicio('outro', 'Outro', ANTIGA));
    await remover();
    await salvar();
    expect(disco.arquivos.get(ANTIGA)).toBe('antiga');
  });

  it.each([
    ['o banco recusa', () => vi.spyOn(repo, 'save').mockRejectedValueOnce(new Error('banco ocupado')).mockName('save')],
    ['o arquivo não muda de nome', () => { disco.falhas.move = true; }],
  ])('falha no meio do salvar (%s): os dois arquivos continuam, e salvar de novo funciona', async (_caso, quebrar) => {
    await remover();
    await escolher();
    quebrar();
    await salvar();
    expect(estado.errorMessage).toBe('exercises.errors.save');
    expect(await conteudoGravado()).toBe('antiga');
    expect(disco.arquivos.get(estado.draft.mediaLocal!)).toBe('nova');

    disco.falhas.move = false;
    await salvar();
    expect(await conteudoGravado()).toBe('nova');
    expect(naPasta()).toHaveLength(1);
  });

  it('o banco grava e só depois dá erro: o arquivo que ele cita não é tirado do lugar', async () => {
    const gravar = repo.save.bind(repo);
    vi.spyOn(repo, 'save').mockImplementationOnce(async (e) => { await gravar(e); throw new Error('depois de gravar'); });
    await remover();
    await escolher();
    await salvar();
    await cancelar();
    expect(await conteudoGravado()).toBe('nova');
  });

  it('o salvar falha e a pessoa desiste: o arquivo escolhido volta a ser descartável', async () => {
    await remover();
    await escolher();
    vi.spyOn(repo, 'save').mockRejectedValueOnce(new Error('banco ocupado'));
    await salvar();
    await cancelar();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
  });

  it('o salvar falha com o formulário já fechado: o arquivo escolhido não sobra', async () => {
    await remover();
    await escolher();
    let falhar!: (erro: Error) => void;
    vi.spyOn(repo, 'save').mockReturnValueOnce(new Promise((_r, rejeitar) => { falhar = rejeitar; }));
    let salvando!: Promise<void>;
    await act(async () => { salvando = estado.onSubmit(); });
    await esperar();
    await cancelar();
    expect(naPasta()).toHaveLength(2);
    await act(async () => { falhar(new Error('banco ocupado')); await salvando; });
    await esperar();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
    expect(await midiaGravada()).toBe(ANTIGA);
  });

  describe('enquanto a mídia é copiada', () => {
    let responder!: (r: unknown) => void;
    beforeEach(async () => {
      await remover();
      galeria.launchImageLibraryAsync.mockReturnValueOnce(new Promise((r) => { responder = r; }));
      await escolher();
    });
    const terminar = async (resposta: unknown) => { await act(async () => { responder(resposta); }); await esperar(); };

    it('salvar espera: nada é gravado nem apagado, e depois vai com a mídia nova', async () => {
      expect(estado.midiaEmPreparo).toBe(true);
      await salvar();
      expect(estado.editingExerciseId).toBe('meu');
      expect(await conteudoGravado()).toBe('antiga');

      await terminar({ canceled: false, assets: [{ uri: GALERIA }] });
      expect(estado.midiaEmPreparo).toBe(false);
      await salvar();
      expect(await conteudoGravado()).toBe('nova');
    });

    it('desistir da escolha libera o salvar', async () => {
      await terminar({ canceled: true, assets: null });
      expect(estado.midiaEmPreparo).toBe(false);
    });

    it('a cópia de um formulário fechado não prende nem libera o seguinte', async () => {
      await abrirEdicao('outro');
      expect(estado.midiaEmPreparo).toBe(false);
      let segunda!: (r: unknown) => void;
      galeria.launchImageLibraryAsync.mockReturnValueOnce(new Promise((r) => { segunda = r; }));
      await escolher();
      await terminar({ canceled: false, assets: [{ uri: GALERIA }] });
      expect(estado.midiaEmPreparo).toBe(true);
      await act(async () => { segunda({ canceled: true, assets: null }); });
      expect(estado.midiaEmPreparo).toBe(false);
    });
  });

  it('dois toques antes de a permissão responder: uma só escolha, e salvar espera por ela', async () => {
    await remover();
    let permitir!: (r: { granted: boolean }) => void;
    vi.spyOn(galeria, 'requestMediaLibraryPermissionsAsync').mockReturnValueOnce(new Promise((r) => { permitir = r; }));
    let responder!: (r: unknown) => void;
    galeria.launchImageLibraryAsync.mockClear();
    galeria.launchImageLibraryAsync.mockReturnValueOnce(new Promise((r) => { responder = r; }));
    const botao = tela.root.findAllByType('Pressable' as never)
      .find((p) => p.findAllByType('Text' as never).some((t) => t.props.children === 'exercises.media.selecionarGaleria'))!;
    await act(async () => {
      const { onPress } = botao.props as { onPress: () => void };
      onPress();
      onPress();
    });
    expect(estado.midiaEmPreparo).toBe(true);
    await act(async () => { permitir({ granted: true }); });
    await esperar();
    expect(galeria.launchImageLibraryAsync).toHaveBeenCalledTimes(1);

    await salvar();
    expect(await conteudoGravado()).toBe('antiga');
    await act(async () => { responder({ canceled: false, assets: [{ uri: GALERIA }] }); });
    await esperar();
    await salvar();
    expect(await conteudoGravado()).toBe('nova');
    expect(naPasta()).toHaveLength(1);
  });

  it('sem permissão para a galeria: o salvar é liberado, e dá para tentar de novo', async () => {
    await remover();
    vi.spyOn(galeria, 'requestMediaLibraryPermissionsAsync').mockResolvedValueOnce({ granted: false });
    await escolher();
    expect(estado.midiaEmPreparo).toBe(false);
    await escolher();
    await salvar();
    expect(await conteudoGravado()).toBe('nova');
  });

  it('a cópia que termina depois de o formulário fechar não entra no próximo', async () => {
    await remover();
    let responder!: (r: unknown) => void;
    galeria.launchImageLibraryAsync.mockReturnValue(new Promise((r) => { responder = r; }));
    await escolher();
    await cancelar();
    responder({ canceled: false, assets: [{ uri: GALERIA }] });
    await esperar();
    expect(estado.draft.mediaLocal).toBeNull();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
  });
});

describe('criar', () => {
  beforeEach(async () => {
    await abrirApp();
    await act(async () => { estado.onChangeField('name', 'Novo'); estado.onChangeField('groupMuscle', 'Peito'); estado.onChangeField('category', 'Isolado'); });
    await escolher();
  });

  it('a mídia ganha o nome do exercício, e a lista já aponta para ela', async () => {
    await salvar();
    expect(await midiaGravada('criado')).toBe(`${PASTA}/criado.mp4`);
    expect(await conteudoGravado('criado')).toBe('nova');
    expect(estado.exercises.find((e) => e.id === 'criado')?.mediaLocal).toBe(`${PASTA}/criado.mp4`);
  });

  it('fechar com a galeria sem resposta: o texto fica, o salvar é liberado e o que chegar tarde é descartado', async () => {
    await remover();
    let responder!: (r: unknown) => void;
    galeria.launchImageLibraryAsync.mockReturnValueOnce(new Promise((r) => { responder = r; }));
    await escolher();
    expect(estado.midiaEmPreparo).toBe(true);
    await act(async () => { estado.onEncerrarPreparoDaMidia!(); });
    expect(estado.midiaEmPreparo).toBe(false);
    expect(estado.draft.name).toBe('Novo');

    await act(async () => { responder({ canceled: false, assets: [{ uri: GALERIA }] }); });
    await esperar();
    expect(estado.draft.mediaLocal).toBeNull();
    expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
    await salvar();
    expect(await repo.findById('criado')).not.toBeNull();
  });

  it('fechar com a mídia já escolhida: ela continua no rascunho e é salva', async () => {
    await act(async () => { estado.onEncerrarPreparoDaMidia!(); });
    await salvar();
    expect(await conteudoGravado('criado')).toBe('nova');
  });

  it('nome repetido: o arquivo escolhido espera a correção', async () => {
    await act(async () => { estado.onChangeField('name', 'Outro'); });
    await salvar();
    expect(disco.arquivos.get(estado.draft.mediaLocal!)).toBe('nova');
    await act(async () => { estado.onChangeField('name', 'Novo'); });
    await salvar();
    expect(await conteudoGravado('criado')).toBe('nova');
  });

  it('o caminho definitivo não pôde ser gravado: o exercício continua com a mídia', async () => {
    vi.spyOn(repo, 'updateMedia').mockRejectedValueOnce(new Error('banco ocupado'));
    await salvar();
    expect(await conteudoGravado('criado')).toBe('nova');
  });
});

describe('app fechado com o formulário aberto', () => {
  const ORFA = `${PASTA}/meu_local.mp4.provisorio-1-a.mp4`;
  const ORFA_ANTIGA = `${PASTA}/tmp_123_local.mp4`;

  it('a próxima abertura apaga só os provisórios que ninguém usa', async () => {
    const emUso = `${PASTA}/tmp_456_local.mp4`;
    const semDono = `${PASTA}/baixada.mp4`;
    for (const uri of [ORFA, ORFA_ANTIGA, emUso, semDono]) disco.arquivos.set(uri, 'x');
    await repo.save(exercicio('outro', 'Outro', emUso));
    await abrirApp();
    expect(naPasta().map(([uri]) => uri).sort()).toEqual([ANTIGA, emUso, semDono].sort());
  });

  it('não apaga nada se o catálogo não pôde ser lido', async () => {
    disco.arquivos.set(ORFA, 'x');
    vi.spyOn(repo, 'list').mockRejectedValue(new Error('banco ocupado'));
    await abrirApp();
    expect(disco.arquivos.has(ORFA)).toBe(true);
  });

  it.each([
    ['banco ocupado', () => { vi.spyOn(repo, 'repararArquivosLocais').mockRejectedValueOnce(new Error('banco ocupado')); }],
    ['pasta ilegível no reparo', () => { disco.falhas.leituras = 1; }], // a primeira leitura é a que acha os provisórios
  ])('%s: o catálogo abre e nenhum provisório é apagado', async (_caso, falhar) => {
    disco.arquivos.set(ORFA, 'x');
    falhar();
    await abrirApp();
    if (disco.falhas.leituras !== Infinity) expect(disco.falhas.leituras).toBeLessThan(0);
    expect(estado.exercises.some((e) => e.id === 'meu')).toBe(true);
    expect(disco.arquivos.has(ORFA)).toBe(true);
  });

  it('fechado entre mover a mídia do exercício novo e gravar o caminho: o caminho é corrigido', async () => {
    await repo.save(exercicio('outro', 'Outro', ORFA_ANTIGA));
    disco.arquivos.set(`${PASTA}/outro.mp4`, 'nova');
    await abrirApp();
    expect(await conteudoGravado('outro')).toBe('nova');
  });
});

describe('o caminho gravado não existe neste aparelho', () => {
  it('backup do banco restaurado depois de uma troca: o exercício volta a apontar para a mídia que ficou', async () => {
    await abrirApp();
    await abrirEdicao();
    await remover();
    await escolher();
    await salvar();
    await act(async () => { tela.unmount(); });
    await repo.save(exercicio('meu', 'Supino Meu', ANTIGA)); // o banco do backup

    await abrirApp();
    expect(await conteudoGravado()).toBe('nova');
    expect(estado.exercises.find((e) => e.id === 'meu')?.mediaLocal).toBe(await midiaGravada());
    expect(naPasta()).toHaveLength(1);
  });

  it('fica com a troca mais recente do próprio exercício, nunca com um provisório, e nada é apagado além dele', async () => {
    disco.arquivos.delete(ANTIGA);
    const recente = `${PASTA}/meu_local-200-b.mov`;
    const outras = [`${PASTA}/meu_local-99-a.mp4`, recente, `${PASTA}/meu_local.gif`, `${PASTA}/meu_local2_local-9999-c.mp4`];
    const provisorio = `${PASTA}/meu_local.mp4.provisorio-5000-d.mp4`;
    for (const uri of [...outras, provisorio]) disco.arquivos.set(uri, uri);
    await abrirApp();
    expect(await midiaGravada()).toBe(recente);
    expect(naPasta().map(([uri]) => uri).sort()).toEqual([...outras].sort());
  });

  it('a pasta do app mudou de lugar (iOS): o arquivo de mesmo nome vale mais que uma troca mais recente', async () => {
    disco.arquivos.set(`${PASTA}/meu_local-200-b.mp4`, 'x');
    await repo.save(exercicio('meu', 'Supino Meu', 'file:///container-antigo/exercises/meu_local.mp4'));
    await repo.save(exercicio('outro', 'Outro', 'file:///container-antigo/exercises/outro.mp4'));
    disco.arquivos.set(`${PASTA}/outro.mp4`, 'de outro');
    await abrirApp();
    expect(await midiaGravada()).toBe(ANTIGA);
    expect(await midiaGravada('outro')).toBe(`${PASTA}/outro.mp4`);
  });

  it('sem nenhum arquivo dele, o exercício abre sem mídia e nada é apagado', async () => {
    disco.arquivos.delete(ANTIGA);
    disco.arquivos.set(`${PASTA}/mais_um_local-1-a.mp4`, 'de outro');
    await abrirApp();
    expect(await midiaGravada()).toBeNull();
    expect(estado.exercises.find((e) => e.id === 'meu')?.mediaLocal).toBeNull();
    expect(naPasta()).toHaveLength(1);
  });

  it('se o arquivo gravado existe, um mais recente não toma o lugar dele', async () => {
    disco.arquivos.set(`${PASTA}/meu_local-200-b.mp4`, 'x');
    await abrirApp();
    expect(await midiaGravada()).toBe(ANTIGA);
  });
});

it('cópia interrompida: nada entra no formulário e o pedaço é apagado', async () => {
  const { guardarMidiaProvisoria } = await import('../../infrastructure/exercises/midiaProvisoria');
  await abrirApp();
  disco.falhas.copy = true;
  await expect(guardarMidiaProvisoria('meu', GALERIA)).rejects.toThrow('disco cheio');
  expect(naPasta()).toEqual([[ANTIGA, 'antiga']]);
});
