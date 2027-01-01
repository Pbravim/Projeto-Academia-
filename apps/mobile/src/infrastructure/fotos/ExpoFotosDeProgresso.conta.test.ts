import { Directory } from 'expo-file-system';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExpoFotosDeProgresso } from './ExpoFotosDeProgresso';

const fs = vi.hoisted(() => ({ arquivos: new Set<string>(), pastas: new Set<string>(), travados: new Set<string>() }));
const expo = vi.hoisted(() => ({ galeria: vi.fn() }));

vi.mock('expo-file-system', () => {
  const juntar = (partes: unknown[]) => partes.map((parte) => (typeof parte === 'string' ? parte : (parte as { uri: string }).uri))
    .map((parte, i) => (i === 0 ? parte.replace(/\/$/, '') : parte.replace(/^\/|\/$/g, ''))).join('/');
  class File {
    uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get name() { return this.uri.split('/').at(-1)!; }
    get exists() { return fs.arquivos.has(this.uri); }
    delete() { fs.arquivos.delete(this.uri); }
    copySync(destino: File) { fs.arquivos.add(destino.uri); }
    rename(nome: string) {
      fs.arquivos.delete(this.uri);
      this.uri = `${this.uri.slice(0, this.uri.lastIndexOf('/'))}/${nome}`;
      fs.arquivos.add(this.uri);
    }
    moveSync(destino: { uri: string }) {
      if (fs.travados.has(this.name)) throw new Error('arquivo em uso');
      fs.arquivos.delete(this.uri);
      this.uri = `${destino.uri}/${this.name}`;
      fs.arquivos.add(this.uri);
    }
  }
  class Pasta {
    readonly uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get exists() { return fs.pastas.has(this.uri); }
    create() { fs.pastas.add(this.uri); }
    list() {
      const filhos: unknown[] = [...fs.arquivos]
        .filter((uri) => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/'))
        .map((uri) => new File(uri));
      for (const pasta of fs.pastas) {
        if (pasta.startsWith(`${this.uri}/`) && !pasta.slice(this.uri.length + 1).includes('/')) filhos.push(new Pasta(pasta));
      }
      return filhos;
    }
  }
  return { File, Directory: Pasta, Paths: { document: { uri: 'file:///docs' }, cache: { uri: 'file:///cache' } } };
});
vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })), launchCameraAsync: vi.fn(), launchImageLibraryAsync: expo.galeria,
}));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: {
    manipulate: () => ({
      resize: vi.fn(),
      renderAsync: async () => ({
        saveAsync: async () => {
          fs.arquivos.add('file:///cache/saida.jpg');
          return { uri: 'file:///cache/saida.jpg' };
        },
      }),
    }),
  },
  SaveFormat: { JPEG: 'jpeg' },
}));

const RAIZ = 'file:///docs/fotos-progresso';
let conta: string | null;
const fotos = () => new ExpoFotosDeProgresso(() => 1000, undefined, () => conta);
const nomes = async () => (await fotos().listar()).map((f) => f.uri.slice(RAIZ.length + 1)).sort();

beforeEach(() => {
  fs.arquivos.clear();
  fs.pastas.clear();
  fs.travados.clear();
  conta = null;
  vi.clearAllMocks();
  expo.galeria.mockResolvedValue({ canceled: false, assets: [{ uri: 'content://a', width: 800, height: 1200 }] });
});

describe('Fotos de progresso por conta', () => {
  it('cada conta grava e lê só a própria pasta', async () => {
    conta = 'conta-a';
    const daA = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    expect(daA?.uri).toBe(`${RAIZ}/conta-conta-a/2026-12-30_frente_1000.jpg`);

    conta = 'conta-b';
    await expect(fotos().listar()).resolves.toEqual([]);
    await fotos().adicionar('galeria', '2026-12-30', 'costas');
    expect(await nomes()).toEqual(['conta-conta-b/2026-12-30_costas_1000.jpg']);

    conta = 'conta-a';
    expect(await nomes()).toEqual(['conta-conta-a/2026-12-30_frente_1000.jpg']);
  });

  it('sem conta, não enxerga as fotos de nenhuma conta', async () => {
    conta = 'conta-a';
    await fotos().adicionar('galeria', '2026-12-30', 'frente');
    conta = null;
    await expect(fotos().listar()).resolves.toEqual([]);
  });

  it('o identificador da conta não escapa da pasta de fotos', async () => {
    conta = '../../fora';
    const foto = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    expect(foto?.uri).toBe(`${RAIZ}/conta-______fora/2026-12-30_frente_1000.jpg`);
  });

  it('fotos tiradas sem conta passam para a primeira conta que entra, e só para ela', async () => {
    await fotos().adicionar('galeria', '2026-12-29', 'frente');
    await fotos().adicionar('galeria', '2026-12-30', 'costas');
    expect(await nomes()).toEqual(['2026-12-29_frente_1000.jpg', '2026-12-30_costas_1000.jpg']);

    conta = 'conta-a';
    expect(await nomes()).toEqual(['conta-conta-a/2026-12-29_frente_1000.jpg', 'conta-conta-a/2026-12-30_costas_1000.jpg']);

    conta = 'conta-b';
    await expect(fotos().listar()).resolves.toEqual([]);
    conta = null;
    await expect(fotos().listar()).resolves.toEqual([]);
  });

  it('conta que já tem pasta não recebe fotos tiradas depois sem conta', async () => {
    conta = 'conta-a';
    await fotos().adicionar('galeria', '2026-12-01', 'frente');
    conta = null;
    await fotos().adicionar('galeria', '2026-12-30', 'frente');

    conta = 'conta-a';
    expect(await nomes()).toEqual(['conta-conta-a/2026-12-01_frente_1000.jpg']);
    conta = null;
    expect(await nomes()).toEqual(['2026-12-30_frente_1000.jpg']);
  });

  it('foto que não consegue mudar de pasta continua sem conta, sem se perder', async () => {
    await fotos().adicionar('galeria', '2026-12-29', 'frente');
    await fotos().adicionar('galeria', '2026-12-30', 'costas');
    fs.travados.add('2026-12-29_frente_1000.jpg');

    conta = 'conta-a';
    expect(await nomes()).toEqual(['conta-conta-a/2026-12-30_costas_1000.jpg']);
    conta = null;
    expect(await nomes()).toEqual(['2026-12-29_frente_1000.jpg']);
  });

  it('a foto vai para a conta de quando foi pedida, mesmo que a sessão mude com a galeria aberta', async () => {
    conta = 'conta-a';
    expo.galeria.mockImplementationOnce(async () => {
      conta = 'conta-b';
      return { canceled: false, assets: [{ uri: 'content://a', width: 800, height: 1200 }] };
    });
    const foto = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    expect(foto?.uri).toContain('/conta-conta-a/');
    await expect(fotos().listar()).resolves.toEqual([]);
  });

  it('remover uma foto de outra conta não apaga a foto do mesmo dia e pose desta conta', async () => {
    conta = 'conta-a';
    const daA = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    conta = 'conta-b';
    const daB = await fotos().adicionar('galeria', '2026-12-30', 'frente');

    await fotos().remover(daA!);
    await expect(fotos().listar()).resolves.toEqual([daB]);
    conta = 'conta-a';
    await expect(fotos().listar()).resolves.toEqual([daA]);
  });

  it('aceita uma pasta raiz própria', async () => {
    conta = 'conta-a';
    const outra = new ExpoFotosDeProgresso(() => 5, new Directory('file:///outro/lugar'), () => conta);
    const foto = await outra.adicionar('galeria', '2026-12-30', 'frente');
    expect(foto?.uri).toBe('file:///outro/lugar/conta-conta-a/2026-12-30_frente_5.jpg');
  });
});
