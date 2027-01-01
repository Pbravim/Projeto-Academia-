import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PrescricaoModal } from '../../prescricoes/PrescricaoUi';

import { AreaComTeclado } from './AreaComTeclado';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Modal: host('Modal'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../areaSegura', () => ({ useAreaSegura: () => ({ top: 0, bottom: 0 }) }));
vi.mock('./Chevron', () => ({ Chevron: () => null }));
vi.mock('./SecondaryButton', () => ({ SecondaryButton: () => null }));
vi.mock('../i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
// No aparelho, é o Metro que troca o arquivo pelo `.android`.
vi.mock('./AreaComTecladoSoAndroid', () => import('./AreaComTecladoSoAndroid.android'));

const render = async (no: Parameters<typeof TestRenderer.create>[0]) => {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(no); });
  return r;
};
const areas = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === ('KeyboardAvoidingView' as never));

describe('área que abre espaço para o teclado', () => {
  it('abre espaço por baixo e repassa estilo e filhos', async () => {
    const r = await render(createElement(AreaComTeclado, { style: { flex: 1 }, children: createElement('Filho') }));
    expect(areas(r)[0].props).toMatchObject({ behavior: 'padding', style: { flex: 1 } });
    expect(areas(r)[0].findAll((n) => n.type === ('Filho' as never))).toHaveLength(1);
  });

  it('no Android, a janela dos formulários do personal põe o conteúdo rolável dentro dela', async () => {
    const r = await render(createElement(PrescricaoModal, { titulo: 'Ficha', onClose: vi.fn(), children: null }));
    expect(areas(r)).toHaveLength(1);
    expect(areas(r)[0].props.behavior).toBe('padding');
    expect(areas(r)[0].findAll((n) => n.type === ('ScrollView' as never))).toHaveLength(1);
  });
});
