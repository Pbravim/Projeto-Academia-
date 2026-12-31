import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExpoFotosDeProgresso } from '../fotos/ExpoFotosDeProgresso';

import { criarArquivosDaConta } from './arquivosDaConta';

const fs = vi.hoisted(() => ({ caminhos: new Set<string>(), travado: '' }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock('expo-file-system', () => {
  class Item {
    readonly uri: string;
    constructor(...partes: (string | { uri: string })[]) { this.uri = partes.map((parte) => (typeof parte === 'string' ? parte : parte.uri)).join('/'); }
    get exists() { return fs.caminhos.has(this.uri); }
    delete() {
      if (fs.travado === this.uri) throw new Error('em uso');
      for (const caminho of [...fs.caminhos]) if (caminho === this.uri || caminho.startsWith(`${this.uri}/`)) fs.caminhos.delete(caminho);
    }
  }
  return { File: Item, Directory: Item, Paths: { document: { uri: 'doc' }, cache: { uri: 'cache' } } };
});

describe('arquivos de uma conta excluída', () => {
  const arquivos = criarArquivosDaConta(new ExpoFotosDeProgresso());
  beforeEach(() => {
    fs.travado = '';
    fs.caminhos = new Set([
      'doc/fotos-progresso', 'doc/fotos-progresso/solta.jpg', 'doc/fotos-progresso/conta-a', 'doc/fotos-progresso/conta-a/1.jpg',
      'doc/fotos-progresso/conta-b', 'doc/fotos-progresso/conta-b/1.jpg', 'doc/academia-pre-import.db', 'doc/SQLite',
    ]);
  });

  it('apaga a pasta de fotos dela e a sobra da importação, e mais nada', () => {
    arquivos.esquecer('a');
    arquivos.esquecer('a');
    expect([...fs.caminhos]).toEqual([
      'doc/fotos-progresso', 'doc/fotos-progresso/solta.jpg', 'doc/fotos-progresso/conta-b', 'doc/fotos-progresso/conta-b/1.jpg', 'doc/SQLite',
    ]);
  });

  it('falha ao apagar chega a quem chamou, para a limpeza ser retomada', () => {
    fs.travado = 'doc/fotos-progresso/conta-a';
    expect(() => arquivos.esquecer('a')).toThrow('em uso');
  });
});
