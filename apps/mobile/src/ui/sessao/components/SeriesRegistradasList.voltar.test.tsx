import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { DegrauForm } from './DegrauForm';
import { SeriesRegistradasList } from './SeriesRegistradasList';

/** Painéis internos da lista de séries fecham com o voltar antes da tela; e os campos do degrau ao digitar. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('./SerieRow', () => ({ SerieRow: host('SerieRow') }));
vi.mock('./SerieEditor', () => ({ SerieEditor: host('SerieEditor') }));
vi.mock('./ProgressaoCard', () => ({ ProgressaoCard: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

type Props = Parameters<typeof SeriesRegistradasList>[0];
const serie = {
  id: 'a', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 40, repeticoes: 10, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null,
};
const props = (over: Partial<Props> = {}) => ({
  series: [serie], trackingType: 'reps_load', realizado: false, bestSerieId: null, locale: 'pt-BR',
  onDeleteSerie: vi.fn(), onUpdateSerie: vi.fn(), onRegistrarSegmento: vi.fn(), onRemoverSegmento: vi.fn(), ...over,
}) as Props;

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const arvore = (p: Props) => createElement(VoltarContext.Provider, { value: pilha }, createElement(SeriesRegistradasList, p));
const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
const voltar = async () => {
  let fechou = false;
  await act(async () => { fechou = pilha.fecharTopo(); });
  return fechou;
};
beforeEach(async () => {
  pilha = criarPilhaDeVoltar();
  await act(async () => { r = TestRenderer.create(arvore(props())); });
});

describe('SeriesRegistradasList — voltar do Android', () => {
  it('fecha a edição da série e só então libera o voltar', async () => {
    expect(await voltar()).toBe(false);
    await act(async () => { todos('SerieRow')[0].props.onLongPress(); });
    expect(todos('SerieEditor')).toHaveLength(1);

    expect(await voltar()).toBe(true);
    expect(todos('SerieEditor')).toHaveLength(0);
    expect(await voltar()).toBe(false);
  });

  it('fecha o "+ degrau" aberto', async () => {
    await act(async () => { todos('SerieRow')[0].props.onAbrirDegrau(); });
    expect(todos('SerieRow')[0].props.degrauAberto).toBe(true);

    expect(await voltar()).toBe(true);
    expect(todos('SerieRow')[0].props.degrauAberto).toBe(false);
  });

  it('série apagada com a edição aberta não deixa um voltar que não faz nada', async () => {
    await act(async () => { todos('SerieRow')[0].props.onLongPress(); });
    await act(async () => { r.update(arvore(props({ series: [{ ...serie, id: 'b' } as never] }))); });
    expect(await voltar()).toBe(false);
  });
});

it('DegrauForm: carga, repetições e descanso selecionam ao focar e trocam o zero pelo que foi digitado', async () => {
  const form = {
    cargaText: '0', repsText: '0', descansoText: '0', error: null,
    setCargaText: vi.fn(), setRepsText: vi.fn(), setDescansoText: vi.fn(),
  };
  await act(async () => { r = TestRenderer.create(createElement(DegrauForm, { titulo: 't', form, showDescanso: true })); });
  expect(todos('TextInput')).toHaveLength(3);
  for (const campo of todos('TextInput')) {
    expect(campo.props.selectTextOnFocus).toBe(true);
    await act(async () => { campo.props.onChangeText('06'); });
  }
  for (const set of [form.setCargaText, form.setRepsText, form.setDescansoText]) expect(set).toHaveBeenCalledWith('6');
});
