import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';

import { AddExercicioSection } from './AddExercicioSection';
import { SeriesRegistradasList } from './SeriesRegistradasList';

/** #306: a gravação pode esperar a vez no banco. Enquanto isso o botão mostra a espera e não repete o pedido. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('./PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

let r: ReactTestRenderer;
const todos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const textos = () => todos('Text').map((n) => [n.props.children].flat(3).join(''));
const botao = (texto: string) => todos('Pressable').find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const pendente = <T,>() => {
  let responder!: (valor: T) => void;
  const fn = vi.fn(() => new Promise<T>((resolve) => { responder = resolve; }));
  return { fn, responder: (valor: T) => act(async () => { responder(valor); }) };
};
const duploToque = (onPress: () => void) => act(async () => { onPress(); onPress(); });

it('adicionar exercício: dois toques pedem uma vez, e a lista mostra qual está entrando', async () => {
  const ex = (name: string) => ({ id: name, name, groupMuscles: ['Costas'], category: null, mediaLocal: null }) as unknown as ExercisePrimitives;
  const { fn, responder } = pendente<void>();
  await act(async () => { r = TestRenderer.create(createElement(AddExercicioSection, { availableExercises: [ex('Remada'), ex('Puxada')], onAdd: fn })); });
  await act(async () => { todos('Pressable')[0].props.onPress(); });

  await duploToque(botao('Remada').props.onPress);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(textos()).toContain('sessao.addExercicio.adicionando');
  expect(botao('Puxada').props.disabled).toBe(true);

  await responder();
  expect(textos()).not.toContain('sessao.addExercicio.adicionando');
  expect(botao('Puxada').props.disabled).toBe(false);
});

const lista = async (props: { onUpdateSerie?: () => Promise<boolean>; onRegistrarSegmento?: () => Promise<boolean> }) => {
  const serie = {
    id: 'sr1', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 61, repeticoes: 8, observacao: null,
    duracaoSegundos: null, distanciaMetros: null, intensidade: null,
  } as SerieComSegmentos;
  await act(async () => {
    r = TestRenderer.create(createElement(SeriesRegistradasList, {
      series: [serie], trackingType: 'reps_load', realizado: false, bestSerieId: null, locale: 'pt-BR',
      onDeleteSerie: vi.fn(), onRemoverSegmento: vi.fn(), onUpdateSerie: vi.fn(), onRegistrarSegmento: vi.fn(), ...props,
    }));
  });
};

it('editar série: mostra a espera; se não gravou, o editor continua aberto com o que foi digitado', async () => {
  const { fn, responder } = pendente<boolean>();
  await lista({ onUpdateSerie: fn });
  await act(async () => { todos('Pressable').find((n) => n.props.onLongPress)!.props.onLongPress(); });
  await act(async () => { todos('TextInput')[0].props.onChangeText('63'); });

  await duploToque(botao('common.save').props.onPress);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(botao('sessao.common.salvando').props.disabled).toBe(true);

  await responder(false);
  expect(todos('TextInput')[0].props.value).toBe('63');

  await act(async () => { botao('common.save').props.onPress(); });
  await responder(true);
  expect(todos('TextInput')).toHaveLength(0);
});

it('degrau: dois toques gravam um só, e o botão mostra a espera', async () => {
  const { fn, responder } = pendente<boolean>();
  await lista({ onRegistrarSegmento: fn });
  await act(async () => { botao('sessao.degrau.adicionar').props.onPress(); });
  await act(async () => { todos('TextInput')[0].props.onChangeText('40'); });
  await act(async () => { todos('TextInput')[1].props.onChangeText('6'); });

  await duploToque(botao('common.ok').props.onPress);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(botao('sessao.common.salvando').props.disabled).toBe(true);
  await responder(true);
  expect(todos('TextInput')).toHaveLength(0);
});
