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

describe('Anexos locais do chat (Expo)', () => {
  it('copia o PDF escolhido para o cache da conta e da conversa e apaga a cópia do picker', async () => {
    fs.arquivos.set('file:///cache/DocumentPicker/exame.pdf', 1234);
    pickers.documento.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/DocumentPicker/exame.pdf', name: 'exame.pdf', mimeType: 'application/pdf' }] });
    const arquivo = await locais().escolher('pdf', 'vínculo/1');
    expect(arquivo).toEqual({ uri: expect.stringMatching(/^file:\/\/\/cache\/chat-anexos\/conta-a\/v_nculo_1\/[\w-]+\.pdf$/), tipo: 'application/pdf', tamanho: 1234 });
    expect(arquivo!.uri).not.toContain('exame');
    expect(fs.arquivos.has('file:///cache/DocumentPicker/exame.pdf')).toBe(false);
    expect(pickers.documento).toHaveBeenCalledWith({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  });

  it('devolve null no cancelamento e recusa formato ou tamanho sem deixar cópia', async () => {
    pickers.imagem.mockResolvedValueOnce({ canceled: true, assets: null });
    await expect(locais().escolher('foto', 'v')).resolves.toBeNull();
    pickers.documento.mockResolvedValueOnce({ canceled: true, assets: null });
    await expect(locais().escolher('pdf', 'v')).resolves.toBeNull();

    fs.arquivos.set('file:///cache/ImagePicker/grande.png', 20_000_001);
    pickers.imagem.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/ImagePicker/grande.png', mimeType: 'image/png' }] });
    await expect(locais().escolher('foto', 'v')).rejects.toEqual(new AnexoInvalidoError('tamanho'));

    fs.arquivos.set('file:///cache/DocumentPicker/planilha.xls', 10);
    pickers.documento.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/DocumentPicker/planilha.xls', name: 'planilha.xls' }] });
    await expect(locais().escolher('pdf', 'v')).rejects.toEqual(new AnexoInvalidoError('tipo'));
    expect([...fs.arquivos.keys()].filter((uri) => uri.includes('chat-anexos'))).toEqual([]);
    expect(fs.arquivos.size).toBe(0);
  });

  it('usa o tamanho do picker no limite exato e converte formatos não suportados para JPEG', async () => {
    fs.arquivos.set('file:///cache/ImagePicker/foto.jpg', 20_000_000);
    pickers.imagem.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/ImagePicker/foto.jpg', mimeType: 'image/jpeg', fileSize: 20_000_000 }] });
    await expect(locais().escolher('foto', 'v')).resolves.toMatchObject({ tipo: 'image/jpeg', tamanho: 20_000_000 });

    fs.arquivos.set('file:///cache/ImagePicker/foto.heic', 50);
    fs.arquivos.set('file:///cache/ImageManipulator/convertida.jpg', 40);
    const saveAsync = vi.fn(async () => ({ uri: 'file:///cache/ImageManipulator/convertida.jpg' }));
    pickers.manipular.mockReturnValueOnce({ renderAsync: async () => ({ saveAsync }) });
    pickers.imagem.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/ImagePicker/foto.heic', mimeType: 'image/heic' }] });
    await expect(locais().escolher('foto', 'v')).resolves.toMatchObject({ tipo: 'image/jpeg', tamanho: 40 });
    expect(saveAsync).toHaveBeenCalledWith({ compress: 0.9, format: 'jpeg' });
    expect(fs.arquivos.has('file:///cache/ImagePicker/foto.heic')).toBe(false);
    expect(fs.arquivos.has('file:///cache/ImageManipulator/convertida.jpg')).toBe(false);
  });

  it('exige sessão para criar temporários e só descarta arquivos da própria área', () => {
    conta = undefined;
    expect(() => locais().abrirTemporario('v', 'image/png', new Uint8Array(3))).toThrow(NotAuthenticatedError);
    fs.arquivos.set('file:///docs/fora.pdf', 1);
    locais().descartar({ uri: 'file:///docs/fora.pdf', tipo: 'application/pdf', tamanho: 1 });
    expect(fs.arquivos.has('file:///docs/fora.pdf')).toBe(true);
  });

  it('abre o PDF no seletor do sistema e apaga o temporário mesmo com falha', async () => {
    pickers.compartilhar.mockRejectedValueOnce(new Error('cancelado'));
    await expect(locais().compartilharPdf('v', new Uint8Array(8))).rejects.toThrow('cancelado');
    expect(pickers.compartilhar).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/chat-anexos\/conta-a\/v\/.+\.pdf$/), {
      mimeType: 'application/pdf', UTI: 'com.adobe.pdf',
    });
    expect(fs.arquivos.size).toBe(0);
    pickers.disponivel.mockResolvedValueOnce(false);
    await expect(locais().compartilharPdf('v', new Uint8Array(8))).rejects.toThrow('Visualizador indisponível');
    expect(fs.arquivos.size).toBe(0);
  });

  it('mantém o último PDF compartilhado enquanto o visualizador externo lê e o troca no próximo', async () => {
    // No Android o shareAsync resolve ao disparar o intent, antes do app escolhido abrir o arquivo.
    const local = locais();
    await local.compartilharPdf('v', new Uint8Array(8));
    const primeiro = pickers.compartilhar.mock.calls.at(-1)![0] as string;
    expect([...fs.arquivos.keys()]).toEqual([primeiro]);

    await local.compartilharPdf('v', new Uint8Array(9));
    const segundo = pickers.compartilhar.mock.calls.at(-1)![0] as string;
    expect(segundo).not.toBe(primeiro);
    expect([...fs.arquivos.keys()]).toEqual([segundo]);

    pickers.compartilhar.mockRejectedValueOnce(new Error('cancelado'));
    await expect(local.compartilharPdf('v', new Uint8Array(10))).rejects.toThrow('cancelado');
    expect(fs.arquivos.size).toBe(0);
  });

  it('transmite multipart com a tentativa e progresso normalizado', async () => {
    const progresso = vi.fn();
    await expect(locais().transmitir({
      url: 'https://api.example.test/anexos', token: 'token-de-teste', tentativaId: 't-1',
      arquivo: { uri: 'file:///cache/chat-anexos/conta-a/v/a.pdf', tipo: 'application/pdf', tamanho: 10 }, aoProgredir: progresso,
    })).resolves.toEqual({ status: 200, corpo: '{"id":"m1"}' });
    expect(fs.uploads[0]).toMatchObject({
      url: 'https://api.example.test/anexos', httpMethod: 'POST', uploadType: 1, fieldName: 'arquivo', mimeType: 'application/pdf',
      parameters: { tentativaId: 't-1' }, headers: { Authorization: 'Bearer token-de-teste' },
    });
    expect(progresso.mock.calls).toEqual([[0.5]]);
  });

  it('descarta temporários de outras contas na troca e de todas no logout', () => {
    const local = locais();
    local.abrirTemporario('v', 'image/png', new Uint8Array(3));
    conta = 'conta-b';
    local.abrirTemporario('v', 'image/png', new Uint8Array(3));
    local.limparOutrasContas();
    expect([...fs.arquivos.keys()].every((uri) => uri.startsWith('file:///cache/chat-anexos/conta-b/'))).toBe(true);
    expect(fs.arquivos.size).toBe(1);
    conta = undefined;
    local.limparOutrasContas();
    expect(fs.arquivos.size).toBe(0);
    fs.pastas.clear();
    expect(() => local.limparOutrasContas()).not.toThrow();
  });

  it('apaga na partida os órfãos da conta atual deixados por uma execução interrompida', async () => {
    // Execução anterior: envio pendente e prévia aberta quando o app morreu.
    fs.arquivos.set('file:///cache/DocumentPicker/exame.pdf', 1234);
    pickers.documento.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///cache/DocumentPicker/exame.pdf', name: 'exame.pdf', mimeType: 'application/pdf' }] });
    const anterior = locais();
    const pendente = await anterior.escolher('pdf', 'v');
    anterior.abrirTemporario('v', 'image/png', new Uint8Array(3));
    fs.arquivos.set('file:///cache/chat-anexos/conta-b/v/velho.png', 3);
    fs.arquivos.set('file:///cache/outro-modulo/manter.bin', 1);
    expect(fs.arquivos.has(pendente!.uri)).toBe(true);

    const ouvintes: (() => void)[] = [];
    const sessao = { subscribe: vi.fn((ouvinte: () => void) => { ouvintes.push(ouvinte); return () => undefined; }) };
    const registrarErro = vi.fn();
    iniciarLimpezaAnexosChat(locais(), sessao, registrarErro);

    expect([...fs.arquivos.keys()]).toEqual(['file:///cache/outro-modulo/manter.bin']);
    expect(registrarErro).not.toHaveBeenCalled();

    // Depois da partida, só a troca de conta limpa, e preserva a conta atual.
    const atual = locais().abrirTemporario('v', 'image/png', new Uint8Array(3));
    fs.arquivos.set('file:///cache/chat-anexos/conta-b/v/outra.png', 3);
    ouvintes[0]();
    expect(fs.arquivos.has(atual.uri)).toBe(true);
    expect(fs.arquivos.has('file:///cache/chat-anexos/conta-b/v/outra.png')).toBe(false);
  });

  it('registra a falha de limpeza sem impedir a montagem da sessão', () => {
    const registrarErro = vi.fn();
    const ouvintes: (() => void)[] = [];
    const falha = {
      limparTudo: vi.fn(() => { throw new Error('disco indisponível'); }),
      limparOutrasContas: vi.fn(() => { throw 'falha sem Error'; }),
    };
    const cancelar = () => undefined;
    expect(iniciarLimpezaAnexosChat(falha, { subscribe: (ouvinte) => { ouvintes.push(ouvinte); return cancelar; } }, registrarErro)).toBe(cancelar);
    ouvintes[0]();
    expect(registrarErro.mock.calls.map(([erro]) => (erro as Error).message)).toEqual(['disco indisponível', 'falha sem Error']);
  });
});
