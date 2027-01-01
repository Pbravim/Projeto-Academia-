import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';
import { ExerciseCatalogFeature } from '../ExerciseCatalogFeature';

/** Página do exercício, aberta pelo nome no catálogo; e o formulário curto, com o resto em "Mais detalhes". */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
const teclado = vi.hoisted(() => ({ dismiss: vi.fn() }));
const catalogo = vi.hoisted(() => ({ estado: {} as Record<string, unknown> }));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
  Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: teclado.dismiss },
  SectionList: (props: {
    style: unknown; ListHeaderComponent?: ReactNode; sections: { key: string; data: { id: string }[] }[];
    renderItem: (i: unknown) => ReactNode; renderSectionHeader: (i: unknown) => ReactNode;
  }) => createElement('SectionList', { style: props.style } as never, props.ListHeaderComponent,
    props.sections.map((section) => createElement('View', { key: section.key }, props.renderSectionHeader({ section }),
      section.data.map((item, index) => createElement('View', { key: item.id }, props.renderItem({ item, index, section })))))),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => 1 }));
vi.mock('../components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null, MidiaDoExercicio: host('Midia') }));
vi.mock('../components/ExerciseFormFields', () => {
  const campo = ({ label }: { label?: string }) => createElement('Text', {}, `campo:${label ?? 'grupos'}`);
  return {
    CATEGORIES: [], EQUIPMENTS: [], EXECUTION_TYPES: [], MOVEMENT_PATTERNS: [], PRIMARY_EQUIPMENTS: [],
    ChipPicker: campo, Field: campo, MultiChipPicker: campo, MediaFields: () => createElement('Text', {}, 'campo:midia'),
  };
});
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../historico/screens/HistoricoExercicioScreen', () => ({ HistoricoExercicioScreen: host('Historico') }));
vi.mock('../../historico/hooks/useHistoricoExercicioController', () => ({
  useHistoricoExercicioController: (id: string, nome: string, _d: unknown, onBack: () => void) => ({ id, nome, onBack }),
}));
vi.mock('../hooks/useExerciseCatalogController', () => ({
  useExerciseCatalogController: (_d: unknown, onViewHistorico: unknown) => ({ ...catalogo.estado, onViewHistorico }),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n/localeContext', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (chave: string, v?: { carga?: number; reps?: number }) => (v?.carga === undefined ? chave : `${v.carga}x${v.reps}`),
}));

const flexora: ExercisePrimitives = {
  id: 'e1', name: 'Elevacao na Maquina', normalizedName: 'elevacao na maquina', groupMuscles: ['Triceps'], category: 'Isolado', equipment: 'Maquina',
  loadUnit: 'kg', isCustom: false, createdAt: 'x', updatedAt: 'x', mediaOnline: null, mediaLocal: 'e1.gif', musculoAlvo: ['triceps', 'flexores_antebraco'],
  movementPattern: null, stabilizers: [], executionType: null, nameVariations: ['Machine Raise'], primaryEquipment: null, secondaryEquipment: null,
  catalogVersion: 1, trackingType: 'reps_load',
};
const rascunho = {
  name: '', groupMuscle: '', category: '', equipment: '', mediaOnline: '', mediaLocal: null, musculoAlvo: '', movementPattern: '', executionType: '',
  primaryEquipment: '', secondaryEquipment: '',
};
const acoes = { onSelectEdit: vi.fn(), onDelete: vi.fn() };

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const textos = () => nos('Text').map((n) => n.props.children as unknown);
const botao = (texto: string) => nos('Pressable').find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const tocar = (no: { props: Record<string, unknown> }) => act(async () => { (no.props.onPress as () => void)(); });
const tela = () => createElement(VoltarContext.Provider, { value: pilha }, createElement(ExerciseCatalogFeature, { dependencies: {} as never }));
const mudar = (estado: Record<string, unknown>) => act(async () => { Object.assign(catalogo.estado, estado); r.update(tela()); });
const listaEscondida = () => [nos('SectionList')[0].props.style].flat().some((s) => (s as { display?: string } | null)?.display === 'none');
const pagina = () => nos('Midia').length > 0;
const abrir = async () => {
  await tocar(botao('Tríceps'));
  await tocar(nos('Pressable').find((n) => n.props.accessibilityLabel === 'Elevação na Máquina, exercises.card.detalhes')!);
};

beforeEach(async () => {
  Object.values(acoes).forEach((fn) => fn.mockClear());
  teclado.dismiss.mockClear();
  catalogo.estado = {
    draft: rascunho, exercises: [flexora], ultimosPesos: new Map([['e1', { cargaKg: 40, repeticoes: 12, dataExecucao: '2026-12-01' }]]),
    alternativas: [], errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null, editingExerciseId: null,
    onChangeField: vi.fn(), onChangeMediaLocal: vi.fn(), onSubmit: vi.fn(), onCancelEdit: vi.fn(), onAddAlternativa: vi.fn(), onRemoveAlternativa: vi.fn(), ...acoes,
  };
  pilha = criarPilhaDeVoltar();
  await act(async () => { r = TestRenderer.create(tela()); });
});

describe('Página do exercício', () => {
  it('abre pelo nome no cartão, com mídia e ficha, acentuadas; campo vazio não aparece', async () => {
    await abrir();
    expect(pagina()).toBe(true);
    expect(listaEscondida()).toBe(true);
    expect(teclado.dismiss).toHaveBeenCalled();
    expect(textos()).toEqual(expect.arrayContaining([
      'Tríceps · Isolado', '40x12', 'Máquina', 'tríceps, flexores antebraço', 'Machine Raise',
    ]));
    expect(textos()).not.toContain('exercises.detail.estabilizadores');
    expect(textos()).not.toContain('exercises.form.padraoMovimento');
  });

  it('Voltar, na tela ou no Android, devolve à lista', async () => {
    await abrir();
    await tocar(botao('common.back'));
    expect(pagina()).toBe(false);
    expect(listaEscondida()).toBe(false);

    await tocar(nos('Pressable').find((n) => String(n.props.accessibilityLabel).endsWith('exercises.card.detalhes'))!);
    expect(pagina()).toBe(true);
    let fechou = false;
    await act(async () => { fechou = pilha.fecharTopo(); });
    expect(fechou).toBe(true);
    expect(pagina()).toBe(false);
  });

  it('o histórico volta para a página do exercício, mesmo enquanto o catálogo recarrega', async () => {
    await abrir();
    await tocar(botao('exercises.detail.verHistorico'));
    const historico = nos('Historico')[0];
    expect(historico.props.id).toBe('e1');
    Object.assign(catalogo.estado, { exercises: [], isLoading: true });
    await act(async () => { (historico.props.onBack as () => void)(); });
    expect(listaEscondida()).toBe(true);
    await mudar({ exercises: [flexora], isLoading: false });
    expect(pagina()).toBe(true);
  });

  it('editar fecha a página e abre o formulário daquele exercício', async () => {
    await abrir();
    await tocar(botao('exercises.detail.editar'));
    expect(acoes.onSelectEdit).toHaveBeenCalledExactlyOnceWith(flexora);
    expect(pagina()).toBe(false);
  });

  it('excluir pergunta antes; excluído, volta à lista; se falhar, diz ali', async () => {
    await abrir();
    await tocar(botao('exercises.detail.excluir'));
    expect(acoes.onDelete).not.toHaveBeenCalled();
    await act(async () => { (nos('ConfirmDialog').find((n) => n.props.visible)!.props.onConfirm as () => void)(); });
    expect(acoes.onDelete).toHaveBeenCalledExactlyOnceWith('e1');

    await mudar({ errorMessage: 'não excluiu' });
    expect(nos('Text').some((n) => n.props.accessibilityRole === 'alert' && n.props.children === 'não excluiu')).toBe(true);
    await mudar({ errorMessage: null, exercises: [] });
    expect(pagina()).toBe(false);
    expect(listaEscondida()).toBe(false);
  });
});

describe('Formulário curto', () => {
  const extras = ['campo:exercises.form.padraoMovimento', 'campo:exercises.form.tipoExecucao', 'campo:exercises.form.equipamentoPrincipal',
    'campo:exercises.form.equipamentoSecundario', 'campo:exercises.form.musculosAlvo', 'campo:midia'];

  it('mostra nome, grupo, categoria e equipamento; o resto só em "Mais detalhes"', async () => {
    await tocar(botao('+ exercises.catalog.newFormTitle'));
    expect(textos().filter((x) => String(x).startsWith('campo:')))
      .toEqual(['campo:exercises.form.nome', 'campo:grupos', 'campo:exercises.form.categoria', 'campo:exercises.form.equipamento']);
    const mais = botao('exercises.form.maisDetalhes');
    expect(mais.props.accessibilityState).toEqual({ expanded: false });

    await tocar(mais);
    expect(textos()).toEqual(expect.arrayContaining(extras));
    expect(botao('exercises.form.maisDetalhes').props.accessibilityState).toEqual({ expanded: true });
  });

  it('ao editar, os substitutos continuam à vista', async () => {
    await mudar({ editingExerciseId: 'e1' });
    expect(textos()).toContain('exercises.catalog.substTitle');
    expect(textos()).not.toContain('campo:midia');
  });
});
