import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { FotoDeProgresso } from '../../domain/fotos/fotosDeProgresso';

import { FotosCard, type FotosDependencies } from './FotosCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Modal: (props: { visible: boolean; children?: ReactNode }) => (props.visible ? createElement('Modal', null, props.children) : null),
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'android' },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../shared/tabActivity', () => ({ useTabActive: () => true }));

const miniaturas = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Image').map((n) => (n.props.source as { uri: string }).uri);

describe('FotosCard: troca de conta', () => {
  it('relê as fotos quando a sessão muda e solta o ouvinte ao desmontar', async () => {
    let daConta: FotoDeProgresso[] = [{ data: '2026-12-30', pose: 'frente', uri: 'file:///a/frente.jpg' }];
    const ouvintes = new Set<() => void>();
    const deps: FotosDependencies = {
      fotos: { listar: async () => daConta, adicionar: async () => null, remover: async () => {} },
      now: () => new Date(2026, 11, 30, 10),
      registrarErro: vi.fn(),
      aoMudarConta: (ouvinte) => {
        ouvintes.add(ouvinte);
        return () => { ouvintes.delete(ouvinte); };
      },
    };
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<FotosCard dependencies={deps} />); });
    expect(miniaturas(r)).toEqual(['file:///a/frente.jpg']);
    expect(ouvintes.size).toBe(1);

    // Outra conta entrou: as fotos da anterior saem da tela.
    daConta = [];
    await act(async () => { for (const ouvinte of ouvintes) ouvinte(); });
    expect(miniaturas(r)).toEqual([]);

    await act(async () => { r.unmount(); });
    expect(ouvintes.size).toBe(0);
  });
});
