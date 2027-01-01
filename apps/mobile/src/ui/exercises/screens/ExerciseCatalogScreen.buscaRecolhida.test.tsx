import { createElement, type ReactNode, type Ref } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';
import type { ExerciseCatalogControllerState } from '../hooks/useExerciseCatalogController';

import { ExerciseCatalogScreen } from './ExerciseCatalogScreen';

/** Buscar recolhe banner e filtros, para os resultados caberem acima do teclado; e o voltar do Android. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const nativo = vi.hoisted(() => ({ tecladoSumiu: null as (() => void) | null, rolar: vi.fn() }));

vi.mock('react-native', async () => {
  const react = await import('react');
  return {
    ActivityIndicator: host('ActivityIndicator'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
    Text: host('Text'), View: host('View'),
    TextInput: react.forwardRef((props: { onBlur?: () => void }, ref: Ref<unknown>) => {
      react.useImperativeHandle(ref, () => ({ blur: () => props.onBlur?.() }));
      return createElement('TextInput', props);
    }),
    SectionList: react.forwardRef((props: {
      ListHeaderComponent?: ReactNode;
      sections: { key: string; data: { title: string; id: string }[] }[];
      renderItem: (info: unknown) => ReactNode;
    }, ref: Ref<unknown>) => {
      react.useImperativeHandle(ref, () => ({ getScrollResponder: () => ({ scrollTo: nativo.rolar }) }));
      return createElement('SectionList', props as never, props.ListHeaderComponent,
        props.sections.flatMap((section) => section.data.map((item, index) =>
          createElement('View', { key: item.id }, props.renderItem({ item, index, section })))));
    }),
    Keyboard: {
      addListener: (_e: string, ouvinte: () => void) => {
        nativo.tecladoSumiu = ouvinte;
        return { remove: () => { nativo.tecladoSumiu = null; } };
      },
    },
    StyleSheet: { create: (s: unknown) => s },
  };
});
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../components/ExerciseFormFields', () => ({
  CATEGORIES: [], EQUIPMENTS: [], EXECUTION_TYPES: [], MOVEMENT_PATTERNS: [], PRIMARY_EQUIPMENTS: [],
  ChipPicker: () => null, MediaFields: () => null, MultiChipPicker: () => null,
  Field: (props: { label: string }) => createElement('Text', {}, `campo:${props.label}`),
}));
vi.mock('../components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../components/ExerciseSection', () => ({
  ExerciseCardRow: (props: { card: { title: string } }) => createElement('Text', {}, props.card.title),
  ExerciseSectionHeader: () => null,
}));
vi.mock('../exerciseMetadataLabels', () => ({ metadataLabel: (_f: string, v: string) => v }));

const exercicio = {
  id: 'e1', name: 'Supino reto', normalizedName: 'supino reto', groupMuscles: ['Peito'], category: 'Composto', equipment: 'Barra',
  loadUnit: 'kg', isCustom: false, createdAt: 'x', updatedAt: 'x', mediaOnline: null, mediaLocal: null, musculoAlvo: [],
  movementPattern: null, stabilizers: [], executionType: null, nameVariations: [], primaryEquipment: null,
  secondaryEquipment: null, catalogVersion: 0, trackingType: 'reps_load',
};
const props = (over: Partial<ExerciseCatalogControllerState> = {}) => ({
  draft: { name: '', groupMuscle: '', category: '', equipment: '', mediaOnline: '', mediaLocal: null, musculoAlvo: '', movementPattern: '', executionType: '', primaryEquipment: '', secondaryEquipment: '' },
  exercises: [exercicio], ultimosPesos: new Map(), alternativas: [], errorMessage: null, feedbackMessage: null,
  isLoading: false, isSubmitting: false, deletingId: null, editingExerciseId: null,
  onChangeField: vi.fn(), onChangeMediaLocal: vi.fn(), onSubmit: vi.fn(), onSelectEdit: vi.fn(), onCancelEdit: vi.fn(),
  onDelete: vi.fn(), onAddAlternativa: vi.fn(), onRemoveAlternativa: vi.fn(), onViewHistorico: vi.fn(),
  ...over,
}) as unknown as ExerciseCatalogControllerState;

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const arvore = (p: ExerciseCatalogControllerState) =>
  createElement(VoltarContext.Provider, { value: pilha }, createElement(ExerciseCatalogScreen, p));
const montar = async (p = props()) => { await act(async () => { r = TestRenderer.create(arvore(p)); }); };
const textos = () => r.root.findAll((n) => n.type === ('Text' as never)).map((n) => String(n.props.children));
const busca = () => r.root.find((n) => n.type === ('TextInput' as never));
const focar = () => act(async () => { busca().props.onFocus(); });
const digitar = (v: string) => act(async () => { busca().props.onChangeText(v); });
const limpar = () => r.root.findAll((n) => n.type === ('Pressable' as never) && n.props.accessibilityLabel === 'exercises.catalog.clearSearch');
const tocarTexto = async (rotulo: string) => {
  const alvo = r.root.findAll((n) => n.type === ('Pressable' as never))
    .find((p) => p.findAll((x) => x.type === ('Text' as never) && x.props.children === rotulo).length > 0)!;
  await act(async () => { alvo.props.onPress(); });
};
const voltar = async () => {
  let fechou = false;
  await act(async () => { fechou = pilha.fecharTopo(); });
  return fechou;
};
const perguntaDeSaida = () => r.root.findAll((n) => n.type === ('ConfirmDialog' as never) && n.props.title === 'common.sairSemSalvarTitulo');
const TOPO = ['exercises.catalog.title', '+ exercises.catalog.newFormTitle', 'exercises.catalog.ordemLabel', 'exercises.catalog.catLabel', 'exercises.catalog.equipLabel'];
const esperarTopo = (visivel: boolean) => {
  for (const item of TOPO) (visivel ? expect(textos()).toContain(item) : expect(textos()).not.toContain(item));
};

beforeEach(() => {
  pilha = criarPilhaDeVoltar();
  nativo.tecladoSumiu = null;
  nativo.rolar.mockClear();
});

describe('ExerciseCatalogScreen — busca com os resultados à vista', () => {
  it('focar a busca recolhe banner, botão e filtros e leva a lista ao topo', async () => {
    await montar();
    esperarTopo(true);

    await focar();

    esperarTopo(false);
    expect(nativo.rolar).toHaveBeenCalledWith({ y: 0, animated: false });
  });

  it('com texto continua recolhida depois de perder o foco, e mostra os resultados', async () => {
    await montar();
    await focar();
    await digitar('supino');
    await act(async () => { busca().props.onBlur(); });

    esperarTopo(false);
    expect(textos()).toContain('Supino reto');
  });

  it('sair da busca sem texto traz tudo de volta', async () => {
    await montar();
    await focar();
    await act(async () => { busca().props.onBlur(); });
    esperarTopo(true);
  });

  it('fechar o teclado (o Android não tira o foco sozinho) sem texto também traz tudo de volta', async () => {
    await montar();
    await focar();
    await act(async () => { nativo.tecladoSumiu!(); });
    esperarTopo(true);
  });

  it('o botão de limpar só aparece com texto, tem rótulo e alvo de toque de 48', async () => {
    await montar();
    expect(limpar()).toHaveLength(0);
    await focar();
    await digitar('supino');
    const [botao] = limpar();
    expect(botao.props.accessibilityRole).toBe('button');
    const estilo = Object.assign({}, ...[botao.props.style({ pressed: false })].flat(3).filter(Boolean));
    expect(estilo.width).toBeGreaterThanOrEqual(48);
    expect(estilo.minHeight).toBeGreaterThanOrEqual(48);

    await act(async () => { botao.props.onPress(); });
    expect(busca().props.value).toBe('');
    expect(limpar()).toHaveLength(0);
  });

  it('o primeiro toque num resultado vale com o teclado aberto', async () => {
    await montar();
    expect(r.root.find((n) => n.type === ('SectionList' as never)).props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('arrastar a lista fecha o teclado também com a busca ainda vazia', async () => {
    await montar();
    await focar();
    expect(r.root.find((n) => n.type === ('SectionList' as never)).props.keyboardDismissMode).toBe('on-drag');
  });

  it('com um filtro ligado, o "limpar filtros" continua visível durante a busca', async () => {
    await montar();
    await tocarTexto('Composto');
    await focar();
    expect(textos()).toContain('exercises.catalog.clearFilters');
    expect(textos()).not.toContain('exercises.catalog.catLabel');
  });
});

describe('ExerciseCatalogScreen — voltar do Android', () => {
  it('fecha "Novo exercício" e só então libera o voltar', async () => {
    await montar();
    expect(await voltar()).toBe(false);
    await tocarTexto('+ exercises.catalog.newFormTitle');
    expect(textos()).toContain('campo:exercises.form.nome');

    expect(await voltar()).toBe(true);
    expect(textos()).not.toContain('campo:exercises.form.nome');
    expect(await voltar()).toBe(false);
  });

  it('editando sem ter mudado nada, encerra a edição', async () => {
    const p = props({ editingExerciseId: 'e1' });
    await montar(p);
    expect(await voltar()).toBe(true);
    expect(p.onCancelEdit).toHaveBeenCalledTimes(1);
  });

  it.each(['voltar', 'cancelar'])('editando com alteração, %s pergunta antes de descartar', async (via) => {
    const sair = async () => { await (via === 'voltar' ? voltar() : tocarTexto('common.cancel')); };
    const original = props({ editingExerciseId: 'e1' });
    await montar(original);
    const p = props({ editingExerciseId: 'e1', draft: { ...original.draft, name: 'Supino novo' } });
    await act(async () => { r.update(arvore(p)); });

    await sair();
    expect(p.onCancelEdit).not.toHaveBeenCalled();
    await act(async () => { perguntaDeSaida()[0].props.onCancel(); });
    expect(perguntaDeSaida()).toHaveLength(0);
    expect(p.onCancelEdit).not.toHaveBeenCalled();

    await sair();
    await act(async () => { perguntaDeSaida()[0].props.onConfirm(); });
    expect(p.onCancelEdit).toHaveBeenCalledTimes(1);
  });

  it('enquanto salva, o voltar não fecha o formulário nem sai da aba', async () => {
    const p = props({ editingExerciseId: 'e1', isSubmitting: true });
    await montar(p);
    expect(await voltar()).toBe(true);
    expect(p.onCancelEdit).not.toHaveBeenCalled();
    expect(perguntaDeSaida()).toHaveLength(0);
  });

  it('um erro na tela não prende o voltar: fecha uma vez e libera', async () => {
    await montar(props({ errorMessage: 'falhou' }));
    expect(await voltar()).toBe(true);
    expect(textos()).not.toContain('falhou');
    expect(await voltar()).toBe(false);

    await act(async () => { r.update(arvore(props())); });
    await act(async () => { r.update(arvore(props({ errorMessage: 'falhou' }))); });
    expect(textos()).toContain('falhou');
  });

  it('com busca digitada, limpa a busca antes de sair da aba', async () => {
    await montar();
    await focar();
    await digitar('supino');
    expect(await voltar()).toBe(true);
    expect(busca().props.value).toBe('');
    esperarTopo(true);
    expect(await voltar()).toBe(false);
  });
});
