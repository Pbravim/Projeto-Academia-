import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FotosCard, type FotosDependencies } from './FotosCard';

/** #273 B10: o quadro "+" parecia botão e não respondia ao toque. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s },
  Text: host('Text'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
vi.mock('../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../shared/components/JanelaDoApp', () => ({
  JanelaDoApp: (p: { visible: boolean; children?: ReactNode }) => (p.visible ? createElement('Janela', null, p.children) : null),
}));
vi.mock('../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../shared/tabActivity', () => ({ useTabActive: () => true }));

let liberar: () => void;
const adicionar = vi.fn(() => new Promise<null>((resolve) => { liberar = () => resolve(null); }));
const deps = {
  fotos: { listar: async () => [{ data: '2026-12-30', pose: 'frente', uri: 'file:///f.jpg' }], adicionar, remover: vi.fn() },
  now: () => new Date(2026, 11, 30, 10), registrarErro: vi.fn(),
} as unknown as FotosDependencies;

let r: ReactTestRenderer;
const por = (id: string) => r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.testID === id);
beforeEach(async () => {
  adicionar.mockClear();
  await act(async () => { r = TestRenderer.create(<FotosCard dependencies={deps} />); });
  await act(async () => { por('fotos-adicionar')[0].props.onPress(); });
});

describe('FotosCard — quadro "+" das poses sem foto', () => {
  it('tocar no "+" abre a galeria para aquela pose', async () => {
    expect(por('fotos-quadro-costas')[0].props.accessibilityLabel).toBe('fotos.galeria: fotos.pose.costas');
    await act(async () => { por('fotos-quadro-costas')[0].props.onPress(); });
    expect(adicionar).toHaveBeenCalledWith('galeria', '2026-12-30', 'costas');
    // Enquanto uma foto é salva, nenhum outro "+" responde.
    expect(por('fotos-quadro-ladoDireito')[0].props.disabled).toBe(true);
    await act(async () => { liberar(); });
    expect(por('fotos-quadro-ladoDireito')[0].props.disabled).toBe(false);
  });

  it('a pose que já tem foto mostra a foto, não o "+"', () => {
    expect(por('fotos-quadro-frente')).toHaveLength(0);
  });
});
