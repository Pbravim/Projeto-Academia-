import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FotoProtegida, type MidiaProtegida } from './FotoProtegida';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const estadoApp = vi.hoisted(() => {
  const listeners = new Set<(estado: string) => void>();
  return {
    listeners,
    addEventListener: (_evento: string, listener: (estado: string) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
});
const arquivos = vi.hoisted(() => ({ apagados: [] as string[] }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'),
  AppState: estadoApp, StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    uri: string;
    exists = false;
    constructor(_dir: object, name: string) { this.uri = `cache://${name}`; }
    create() { this.exists = true; }
    write() {}
    delete() { arquivos.apagados.push(this.uri); this.exists = false; }
  },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const jpeg: MidiaProtegida = { tipo: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) };
let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  estadoApp.listeners.clear();
  arquivos.apagados.length = 0;
});

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((text) => text.props.children === label),
  );
}
async function tocar(label: string) {
  await act(async () => { botao(label)!.props.onPress(); await Promise.resolve(); });
}
function modal() { return renderer!.root.findByType('Modal'); }
function imagens() { return renderer!.root.findAllByType('Image'); }

async function montar(carregar: () => Promise<MidiaProtegida>) {
  await act(async () => { renderer = TestRenderer.create(<FotoProtegida rotulo="Foto 1" carregar={carregar} />); });
}

describe('FotoProtegida', () => {
  it('mostra o erro de leitura e tenta de novo pelo botão', async () => {
    const carregar = vi.fn<() => Promise<MidiaProtegida>>()
      .mockRejectedValueOnce(new Error('rede'))
      .mockResolvedValueOnce(jpeg);
    await montar(carregar);
    await tocar('Foto 1');
    expect(botao('Tentar novamente')).toBeDefined();

    await tocar('Tentar novamente');
    expect(carregar).toHaveBeenCalledTimes(2);
    expect(imagens()[0]?.props.source.uri).toMatch(/^cache:\/\/avaliacao-.+\.jpg$/);
    expect(botao('Tentar novamente')).toBeUndefined();
  });

  it('recusa formato inesperado sem gravar arquivo', async () => {
    await montar(async () => ({ tipo: 'image/gif', bytes: new Uint8Array() }) as unknown as MidiaProtegida);
    await tocar('Foto 1');
    expect(imagens()).toHaveLength(0);
    expect(botao('Tentar novamente')).toBeDefined();
  });

  it('fecha e apaga o arquivo ao sair do primeiro plano; o fechamento pelo sistema também fecha', async () => {
    await montar(async () => ({ tipo: 'image/png', bytes: new Uint8Array([9]) }));
    await tocar('Foto 1');
    expect(imagens()[0]?.props.source.uri).toMatch(/\.png$/);

    await act(async () => { for (const listener of estadoApp.listeners) listener('background'); });
    expect(modal().props.visible).toBe(false);
    expect(imagens()).toHaveLength(0);
    expect(arquivos.apagados).toHaveLength(1);

    await tocar('Foto 1');
    expect(modal().props.visible).toBe(true);
    await act(async () => { for (const listener of estadoApp.listeners) listener('active'); });
    expect(modal().props.visible).toBe(true);
    await act(async () => { modal().props.onRequestClose(); });
    expect(modal().props.visible).toBe(false);
    expect(arquivos.apagados).toHaveLength(2);
  });

  it('ignora a leitura que termina depois do fechamento', async () => {
    let concluir!: (midia: MidiaProtegida) => void;
    await montar(() => new Promise((resolve) => { concluir = resolve; }));
    await tocar('Foto 1');
    await tocar('Fechar foto');
    await act(async () => { concluir(jpeg); await Promise.resolve(); });
    expect(imagens()).toHaveLength(0);
    expect(arquivos.apagados).toHaveLength(0);
  });
});
