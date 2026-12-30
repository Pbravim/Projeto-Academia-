import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FotoSemPermissaoError } from '../../domain/fotos/fotosDeProgresso';

import { ExpoFotosDeProgresso } from './ExpoFotosDeProgresso';

const fs = vi.hoisted(() => ({ arquivos: new Set<string>(), pastas: new Set<string>(), falharCopia: false, falharApagar: '' }));
const expo = vi.hoisted(() => ({
  permissao: vi.fn(), camera: vi.fn(), galeria: vi.fn(), manipular: vi.fn(), resize: vi.fn(), salvar: vi.fn(),
}));

vi.mock('expo-file-system', () => {
  const juntar = (partes: unknown[]) => partes.map((parte) => (typeof parte === 'string' ? parte : (parte as { uri: string }).uri))
    .map((parte, i) => (i === 0 ? parte.replace(/\/$/, '') : parte.replace(/^\/|\/$/g, ''))).join('/');
  class File {
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get name() { return this.uri.split('/').at(-1)!; }
    get exists() { return fs.arquivos.has(this.uri); }
    uri: string;
    delete() {
      if (fs.falharApagar && this.uri.endsWith(fs.falharApagar)) throw new Error('arquivo em uso');
      fs.arquivos.delete(this.uri);
    }
    copySync(destino: File) {
      // Como no aparelho: a cópia que falha no meio deixa um arquivo truncado para trás.
      fs.arquivos.add(destino.uri);
      if (fs.falharCopia) throw new Error('disco cheio');
    }
    rename(nome: string) {
      fs.arquivos.delete(this.uri);
      this.uri = `${this.uri.slice(0, this.uri.lastIndexOf('/'))}/${nome}`;
      fs.arquivos.add(this.uri);
    }
  }
  class Directory {
    readonly uri: string;
    constructor(...partes: unknown[]) { this.uri = juntar(partes); }
    get exists() { return fs.pastas.has(this.uri); }
    create() { fs.pastas.add(this.uri); }
    list() {
      const itens: unknown[] = [...fs.arquivos].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri));
      // Uma subpasta estranha não é foto e não pode quebrar a listagem.
      itens.push(new Directory(this.uri, 'outra-pasta'));
      return itens;
    }
  }
  return { File, Directory, Paths: { document: { uri: 'file:///docs' }, cache: { uri: 'file:///cache' } } };
});
vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: expo.permissao, launchCameraAsync: expo.camera, launchImageLibraryAsync: expo.galeria,
}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: expo.manipular }, SaveFormat: { JPEG: 'jpeg' } }));

const RAIZ = 'file:///docs/fotos-progresso';
let agora = 1000;
const fotos = () => new ExpoFotosDeProgresso(() => agora);
const escolhida = (uri: string, width = 3000, height = 4000) => ({ canceled: false, assets: [{ uri, width, height }] });

beforeEach(() => {
  fs.arquivos.clear();
  fs.pastas.clear();
  fs.falharCopia = false;
  fs.falharApagar = '';
  agora = 1000;
  vi.clearAllMocks();
  expo.permissao.mockResolvedValue({ granted: true });
  expo.salvar.mockImplementation(async () => {
    fs.arquivos.add('file:///cache/ImageManipulator/saida.jpg');
    return { uri: 'file:///cache/ImageManipulator/saida.jpg' };
  });
  expo.manipular.mockImplementation(() => ({ resize: expo.resize, renderAsync: async () => ({ saveAsync: expo.salvar }) }));
});

describe('Fotos de progresso no aparelho (Expo)', () => {
  it('sem pasta ainda, não há fotos', async () => {
    await expect(fotos().listar()).resolves.toEqual([]);
  });

  it('guarda a foto da galeria reduzida, em JPEG, e limpa os temporários', async () => {
    fs.arquivos.add('file:///cache/ImagePicker/a.heic');
    expo.galeria.mockResolvedValueOnce(escolhida('file:///cache/ImagePicker/a.heic'));

    const foto = await fotos().adicionar('galeria', '2026-12-30', 'frente');

    expect(foto).toEqual({ data: '2026-12-30', pose: 'frente', uri: `${RAIZ}/2026-12-30_frente_1000.jpg` });
    expect(expo.galeria).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1, exif: false });
    expect(expo.permissao).not.toHaveBeenCalled();
    expect(expo.resize).toHaveBeenCalledWith({ height: 1600 });
    expect(expo.salvar).toHaveBeenCalledWith({ compress: 0.8, format: 'jpeg' });
    expect([...fs.arquivos]).toEqual([`${RAIZ}/2026-12-30_frente_1000.jpg`]);
    await expect(fotos().listar()).resolves.toEqual([foto]);
  });

  it('foto deitada reduz pela largura e foto pequena não é redimensionada', async () => {
    expo.galeria.mockResolvedValueOnce(escolhida('content://a', 4000, 3000));
    await fotos().adicionar('galeria', '2026-12-30', 'frente');
    expect(expo.resize).toHaveBeenLastCalledWith({ width: 1600 });

    expo.resize.mockClear();
    expo.galeria.mockResolvedValueOnce(escolhida('content://b', 800, 1200));
    await fotos().adicionar('galeria', '2026-12-30', 'costas');
    expect(expo.resize).not.toHaveBeenCalled();
  });

  it('não apaga o original que mora fora do cache do app', async () => {
    fs.arquivos.add('file:///storage/DCIM/original.jpg');
    expo.galeria.mockResolvedValueOnce(escolhida('file:///storage/DCIM/original.jpg'));
    await fotos().adicionar('galeria', '2026-12-30', 'frente');
    expect(fs.arquivos.has('file:///storage/DCIM/original.jpg')).toBe(true);
  });

  it('câmera pede permissão; negada, avisa sem abrir a câmera', async () => {
    expo.permissao.mockResolvedValueOnce({ granted: false });
    await expect(fotos().adicionar('camera', '2026-12-30', 'frente')).rejects.toBeInstanceOf(FotoSemPermissaoError);
    expect(expo.camera).not.toHaveBeenCalled();

    expo.camera.mockResolvedValueOnce(escolhida('file:///cache/Camera/x.jpg'));
    const foto = await fotos().adicionar('camera', '2026-12-30', 'ladoDireito');
    expect(foto?.pose).toBe('ladoDireito');
    expect(expo.galeria).not.toHaveBeenCalled();
  });

  it('desistir na câmera ou na galeria não grava nada', async () => {
    expo.galeria.mockResolvedValueOnce({ canceled: true, assets: null });
    await expect(fotos().adicionar('galeria', '2026-12-30', 'frente')).resolves.toBeNull();
    expo.camera.mockResolvedValueOnce({ canceled: false, assets: [] });
    await expect(fotos().adicionar('camera', '2026-12-30', 'frente')).resolves.toBeNull();
    expect(fs.arquivos.size).toBe(0);
    expect(expo.manipular).not.toHaveBeenCalled();
  });

  it('foto nova substitui a do mesmo dia e pose, com endereço diferente', async () => {
    expo.galeria.mockResolvedValue(escolhida('content://a'));
    const primeira = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    // Relógio parado (ou atrasado): o endereço ainda precisa mudar.
    const segunda = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    await fotos().adicionar('galeria', '2026-12-30', 'costas');
    await fotos().adicionar('galeria', '2026-12-29', 'frente');

    expect(segunda!.uri).not.toBe(primeira!.uri);
    expect(fs.arquivos.has(primeira!.uri)).toBe(false);
    const lista = await fotos().listar();
    expect(lista.map((f) => `${f.data} ${f.pose}`).sort()).toEqual(['2026-12-29 frente', '2026-12-30 costas', '2026-12-30 frente']);
    expect(lista.find((f) => f.data === '2026-12-30' && f.pose === 'frente')?.uri).toBe(segunda!.uri);
  });

  it('falha ao gravar mantém a foto anterior e limpa o temporário', async () => {
    expo.galeria.mockResolvedValue(escolhida('content://a'));
    const anterior = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    fs.falharCopia = true;
    await expect(fotos().adicionar('galeria', '2026-12-30', 'frente')).rejects.toThrow('disco cheio');
    expect([...fs.arquivos]).toEqual([anterior!.uri]);
  });

  it('a listagem ignora arquivos estranhos e apaga sobra de troca interrompida', async () => {
    fs.pastas.add(RAIZ);
    fs.arquivos.add(`${RAIZ}/2026-12-30_frente_5.jpg`);
    fs.arquivos.add(`${RAIZ}/2026-12-30_frente_9.jpg`);
    fs.arquivos.add(`${RAIZ}/2026-12-30_frente_7.jpg`);
    fs.arquivos.add(`${RAIZ}/anotacao.txt`);

    await expect(fotos().listar()).resolves.toEqual([{ data: '2026-12-30', pose: 'frente', uri: `${RAIZ}/2026-12-30_frente_9.jpg` }]);
    expect([...fs.arquivos].sort()).toEqual([`${RAIZ}/2026-12-30_frente_9.jpg`, `${RAIZ}/anotacao.txt`]);
  });

  it('remove só a foto pedida', async () => {
    expo.galeria.mockResolvedValue(escolhida('content://a'));
    const frente = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    const costas = await fotos().adicionar('galeria', '2026-12-30', 'costas');
    await fotos().remover(frente!);
    await expect(fotos().listar()).resolves.toEqual([costas]);
    await expect(fotos().remover(frente!)).resolves.toBeUndefined();
  });

  it('falha ao apagar a foto sobe para a tela avisar', async () => {
    expo.galeria.mockResolvedValue(escolhida('content://a'));
    const frente = await fotos().adicionar('galeria', '2026-12-30', 'frente');
    fs.falharApagar = '.jpg';
    await expect(fotos().remover(frente!)).rejects.toThrow('arquivo em uso');
    fs.falharApagar = '';
    await expect(fotos().listar()).resolves.toEqual([frente]);
  });

  it('cópia interrompida de uma execução anterior não vira foto nem derruba a foto boa', async () => {
    fs.pastas.add(RAIZ);
    fs.arquivos.add(`${RAIZ}/2026-12-30_frente_5.jpg`);
    fs.arquivos.add(`${RAIZ}/2026-12-30_frente_9.jpg.parcial`);
    await expect(fotos().listar()).resolves.toEqual([{ data: '2026-12-30', pose: 'frente', uri: `${RAIZ}/2026-12-30_frente_5.jpg` }]);
    expect([...fs.arquivos]).toEqual([`${RAIZ}/2026-12-30_frente_5.jpg`]);
  });
});
