import { createElement, type ReactNode, type Ref } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import type { PlanoControllerState } from '../hooks/usePlanoController';
import type { TreinoListControllerState } from '../hooks/useTreinoListController';

import { TreinoListScreen } from './TreinoListScreen';

// #116: "Criar primeiro treino" centralizado e formulário de criação só sob demanda.

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

const focusSpy = vi.hoisted(() => vi.fn());

vi.mock('react-native', async () => {
  const react = await import('react');
  return {
    ActivityIndicator: host('ActivityIndicator'),
    Modal: (props: Record<string, unknown>) =>
      props.visible ? createElement('View', {}, props.children as ReactNode) : null,
    Pressable: host('Pressable'),
    ScrollView: host('ScrollView'),
    Text: host('Text'),
    TextInput: react.forwardRef((props: Record<string, unknown>, ref: Ref<unknown>) => {
      react.useImperativeHandle(ref, () => ({ focus: focusSpy }));
      return createElement('TextInput', props);
    }),
    View: host('View'),
    StyleSheet: { create: (s: unknown) => s },
  };
});

vi.mock('../components/PlanoPickerModal', () => ({
  PlanoPickerModal: (props: Record<string, unknown>) => createElement('PlanoPickerModal', props),
}));
vi.mock('../components/PlanoSemanalCard', () => ({
  PlanoSemanalCard: (props: Record<string, unknown>) => createElement('PlanoSemanalCard', props),
}));

vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
}));

vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

function extractText(node: unknown, seen = new Set<unknown>()): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((n) => extractText(n, seen)).join('');
  if (typeof node === 'object') {
    if (seen.has(node)) return '';
    seen.add(node);
    const children = (node as { props?: { children?: unknown } }).props?.children;
    return extractText(children, seen);
  }
  return '';
}

function pressableWithText(renderer: ReactTestRenderer, text: string) {
  // Prefere Pressables com accessibilityRole="button": o card do treino
  // (sem role) envolve os botões de ação e "vazaria" como primeiro match se
  // a busca não priorizasse os botões de verdade.
  const button = renderer.root
    .findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button')
    .find((p) => extractText(p.props.children).includes(text));
  if (button) return button;
  return renderer.root
    .findAll((node) => node.type === 'Pressable')
    .find((p) => extractText(p.props.children).includes(text));
}

function hasNestedPressable(node: { children: unknown[] }): boolean {
  return node.children.some((child) => {
    if (typeof child === 'string') return false;
    const instance = child as { type: unknown; children: unknown[] };
    if (instance.type === 'Pressable') return true;
    return hasNestedPressable(instance);
  });
}

/** Só os Pressables "folha" (sem outro Pressable aninhado) com o texto — evita
 * casar com wrappers (card, overlay) cujo texto extraído inclui o do filho. */
function leafPressablesWithText(renderer: ReactTestRenderer, text: string) {
  return renderer.root
    .findAll((node) => node.type === 'Pressable')
    .filter((p) => extractText(p.props.children).includes(text))
    .filter((p) => !hasNestedPressable(p));
}

/** Link que abre a ficha com o título informado. */
function cardWithTitle(renderer: ReactTestRenderer, title: string) {
  return renderer.root
    .findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole !== 'button')
    .find((p) => extractText(p.props.children).includes(title))!;
}

function cardContainerWithTitle(renderer: ReactTestRenderer, title: string) {
  return renderer.root
    .findAll((node) => node.type === 'View' && node.props.testID?.startsWith('treino-card-'))
    .find((node) => extractText(node.props.children).includes(title))!;
}

function textInputWithPlaceholder(renderer: ReactTestRenderer, placeholder: string) {
  return renderer.root
    .findAllByType('TextInput' as never)
    .find((n) => (n.props as { placeholder?: string }).placeholder === placeholder)!;
}

async function render(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(el);
  });
  return renderer;
}

function treino(id: string, name: string, objetivo: string | null = null): TreinoPrimitives {
  return { id, name, objetivo, createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z' };
}

const emptyPlanoSemanal: PlanoSemanal = { seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };

function planoState(overrides: Partial<PlanoControllerState> = {}): PlanoControllerState {
  return {
    plano: emptyPlanoSemanal,
    diaSelecionado: null,
    isLoading: false,
    errorMessage: null,
    onSelectDia: vi.fn(),
    onSetTreino: vi.fn(),
    onClosePicker: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

type ScreenProps = TreinoListControllerState & { plano: PlanoControllerState; onImportar: () => void };

function baseProps(overrides: Partial<ScreenProps> = {}): ScreenProps {
  return {
    draft: { name: '', objetivo: '' },
    treinos: [],
    treinosVazios: new Set(),
    errorMessage: null,
    feedbackMessage: null,
    isLoading: false,
    isSubmitting: false,
    deletingId: null,
    duplicandoId: null,
    arquivandoId: null,
    feedbackArquivo: null,
    onSetArquivado: vi.fn(),
    onChangeField: vi.fn(),
    onSubmit: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onDuplicate: vi.fn().mockResolvedValue(undefined),
    onSelectTreino: vi.fn(),
    reload: vi.fn(),
    plano: planoState(),
    onImportar: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  focusSpy.mockClear();
});


const campoNome = (r: ReactTestRenderer) => r.root
  .findAll((n) => n.type === 'TextInput' && n.props.placeholder === 'treinos.list.namePlaceholder');
const press = async (r: ReactTestRenderer, texto: string) => {
  const botao = pressableWithText(r, texto)!;
  await act(async () => { (botao.props as { onPress: () => void }).onPress(); });
};

describe('TreinoListScreen — formulário sob demanda (#116)', () => {
  beforeEach(() => focusSpy.mockClear());

  it('sem treinos: CTA centralizada, formulário fechado e importação disponível', async () => {
    const r = await render(createElement(TreinoListScreen, baseProps()));
    expect(campoNome(r)).toHaveLength(0);
    expect(pressableWithText(r, 'treinos.list.criarTreino')).toBeUndefined();
    expect(pressableWithText(r, 'treinos.list.importarTreino')).toBeDefined();
    const cta = pressableWithText(r, 'treinos.list.emptyStateCta')!;
    const estilo = [(cta.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false })].flat(2);
    expect(estilo).toContainEqual(expect.objectContaining({ alignSelf: 'center' }));
  });

  it('a CTA abre o formulário logo abaixo do estado vazio e foca o nome', async () => {
    const r = await render(createElement(TreinoListScreen, baseProps()));
    await press(r, 'treinos.list.emptyStateCta');
    expect(campoNome(r)).toHaveLength(1);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    const ordem = r.root.findAll((n) => n.type === 'View' && typeof n.props.testID === 'string' && n.props.testID.startsWith('treinos-'))
      .map((n) => n.props.testID);
    expect(ordem.indexOf('treinos-vazio')).toBe(ordem.indexOf('treinos-formulario') - 1);
  });

  it('com treinos: "Novo treino" abre o mesmo formulário e foca o nome', async () => {
    const r = await render(createElement(TreinoListScreen, baseProps({ treinos: [treino('t1', 'Peito')] })));
    expect(campoNome(r)).toHaveLength(0);
    expect(pressableWithText(r, 'treinos.list.importarTreino')).toBeDefined();
    await press(r, 'treinos.list.novoTreino');
    expect(campoNome(r)).toHaveLength(1);
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('mantém aberto um rascunho já digitado ou em envio', async () => {
    let r = await render(createElement(TreinoListScreen, baseProps({ draft: { name: 'Pei', objetivo: '' } })));
    expect(campoNome(r)).toHaveLength(1);
    r = await render(createElement(TreinoListScreen, baseProps({ isSubmitting: true })));
    expect(campoNome(r)).toHaveLength(1);
  });

  it('fecha o formulário quando o treino novo entra na lista', async () => {
    const r = await render(createElement(TreinoListScreen, baseProps()));
    await press(r, 'treinos.list.emptyStateCta');
    await act(async () => { r.update(createElement(TreinoListScreen, baseProps({ treinos: [treino('t1', 'Peito')] }))); });
    expect(campoNome(r)).toHaveLength(0);
  });
});
