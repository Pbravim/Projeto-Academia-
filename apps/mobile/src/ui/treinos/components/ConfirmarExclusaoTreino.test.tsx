import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmarExclusaoTreino } from './ConfirmarExclusaoTreino';

/** A pergunta de excluir treino, com o diálogo de verdade: reabrir recomeça do zero, e fonte grande não esconde os botões. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Modal: (props: Record<string, unknown>) => (props.visible ? createElement('Modal', props, props.children as ReactNode) : null),
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const onConfirm = vi.fn();
const temSessaoEmAndamento = vi.fn(async () => true);
let r: ReactTestRenderer;
const pergunta = (treinoId: string | null) => createElement(ConfirmarExclusaoTreino, { treinoId, temSessaoEmAndamento, onConfirm, onCancel: () => {} });
const mostrar = (treinoId: string | null) => act(async () => { r.update(pergunta(treinoId)); });
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const dentro = (raiz: ReturnType<typeof nos>[number], tipo: string) => raiz.findAll((n) => (n.type as unknown) === tipo);
const caixa = () => nos('Pressable').find((n) => n.props.accessibilityRole === 'checkbox')!;
const tocar = (n: { props: Record<string, unknown> }) => act(async () => { (n.props.onPress as () => void)(); });

beforeEach(async () => {
  vi.clearAllMocks();
  await act(async () => { r = TestRenderer.create(pergunta(null)); });
});

describe('ConfirmarExclusaoTreino', () => {
  it('desistir e reabrir o MESMO treino traz a caixa desmarcada e confere a sessão em andamento de novo', async () => {
    await mostrar('a');
    await tocar(caixa());
    expect(caixa().props.accessibilityState).toEqual({ checked: true });
    await mostrar(null);
    expect(nos('Modal')).toHaveLength(0);

    await mostrar('a');
    expect(caixa().props.accessibilityState).toEqual({ checked: false });
    expect(temSessaoEmAndamento).toHaveBeenCalledTimes(2);
    await tocar(nos('Pressable').at(-1)!);
    expect(onConfirm.mock.calls).toEqual([['a']]);
  });

  it('mensagem, aviso e caixa rolam; os botões ficam fora da rolagem, sempre à vista', async () => {
    await mostrar('a');
    const [corpo] = nos('ScrollView');
    const textosQueRolam = dentro(corpo, 'Text').map((n) => n.props.children);
    expect(textosQueRolam).toEqual([
      'treinos.list.confirmDeleteTitle', 'treinos.list.confirmDeleteMessage', 'treinos.list.confirmDeleteEmAndamento', 'treinos.list.apagarHistorico',
    ]);
    expect(dentro(corpo, 'Pressable').map((n) => n.props.accessibilityRole)).toEqual(['checkbox']);
    expect(corpo.props.style).toMatchObject({ flexGrow: 0, flexShrink: 1 });

    const cartao = nos('Pressable').find((n) => !n.props.accessibilityRole && dentro(n, 'Pressable').every((f) => f === n || f.props.accessibilityRole))!;
    expect((cartao.props.style as { maxHeight?: string }).maxHeight).toMatch(/%$/);
  });
});
