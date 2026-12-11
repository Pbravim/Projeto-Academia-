import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { AnexoInvalidoError } from './AnexosChat';
import { ExpoAnexosChatLocais, iniciarLimpezaAnexosChat } from './ExpoAnexosChatLocais';

const fs = vi.hoisted(() => ({ arquivos: new Map<string, number>(), pastas: new Set<string>(), uploads: [] as unknown[] }));
const pickers = vi.hoisted(() => ({ imagem: vi.fn(), documento: vi.fn(), compartilhar: vi.fn(), disponivel: vi.fn(async () => true), manipular: vi.fn() }));

vi.mock('expo-file-system', () => {
  const juntar = (partes: unknown[]) => partes.map((parte) => typeof parte === 'string' ? parte : (parte as { uri: string }).uri)
    .map((parte, i) => i === 0 ? parte.replace(/\/$/, '') : parte.replace(/^\/|\/$/g, '')).join('/');
  class File {
    readonly uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get name() { return this.uri.split('/').at(-1)!; }
    get exists() { return fs.arquivos.has(this.uri); }
    get size() { return fs.arquivos.get(this.uri) ?? null; }
    create() { fs.arquivos.set(this.uri, 0); }
    write(bytes: Uint8Array) { fs.arquivos.set(this.uri, bytes.length); }
    delete() { fs.arquivos.delete(this.uri); }
    copySync(destino: File) { fs.arquivos.set(destino.uri, fs.arquivos.get(this.uri) ?? 0); }
    async upload(url: string, options: { onProgress?: (p: { bytesSent: number; totalBytes: number }) => void }) {
      fs.uploads.push({ url, ...options, uri: this.uri });
      options.onProgress?.({ bytesSent: 5, totalBytes: 10 });
      options.onProgress?.({ bytesSent: 0, totalBytes: 0 });
      return { status: 200, body: '{"id":"m1"}', headers: {} };
    }
  }
  class Directory {
    readonly uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get name() { return this.uri.split('/').at(-1)!; }
    get exists() { return fs.pastas.has(this.uri) || [...fs.arquivos.keys()].some((uri) => uri.startsWith(`${this.uri}/`)); }
    create() { fs.pastas.add(this.uri); }
    delete() {
      for (const uri of [...fs.arquivos.keys()]) if (uri.startsWith(`${this.uri}/`)) fs.arquivos.delete(uri);
      for (const uri of [...fs.pastas]) if (uri === this.uri || uri.startsWith(`${this.uri}/`)) fs.pastas.delete(uri);
    }
    list() {
      const filhos = new Set([...fs.pastas, ...fs.arquivos.keys()].filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => uri.slice(this.uri.length + 1).split('/')[0]));
      return [...filhos].map((nome) => new Directory(this.uri, nome));
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } }, UploadType: { MULTIPART: 1 } };
});
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: pickers.imagem }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: pickers.documento }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: pickers.disponivel, shareAsync: pickers.compartilhar }));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: pickers.manipular }, SaveFormat: { JPEG: 'jpeg' },
}));

let conta: string | undefined = 'conta-a';
const locais = () => new ExpoAnexosChatLocais(() => conta);

beforeEach(() => {
  fs.arquivos.clear();
  fs.pastas.clear();
  fs.uploads.length = 0;
  conta = 'conta-a';
  vi.clearAllMocks();
});

describe('Anexos locais do chat (Expo): tamanho real da cópia', () => {
  it('confere o tamanho real da cópia e a apaga quando o picker subestimou o arquivo', async () => {
    fs.arquivos.set('file:///cache/DocumentPicker/grande.pdf', 20_000_001);
    pickers.documento.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/DocumentPicker/grande.pdf', name: 'grande.pdf', mimeType: 'application/pdf', size: 100 }] });
    await expect(locais().escolher('pdf', 'v')).rejects.toEqual(new AnexoInvalidoError('tamanho'));
    expect(fs.arquivos.size).toBe(0);
  });
});
