import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';

import { SeriesRegistradasList } from './SeriesRegistradasList';

/** #310 item 7: o degrau gravado com atraso fecha o formulário da própria série, não o que foi aberto depois. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('./PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

let r: ReactTestRenderer;
const todos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const botoes = (texto: string) => todos('Pressable').filter((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0);

it('o formulário da segunda série continua aberto quando o degrau da primeira termina de gravar', async () => {
  const serie = (id: string, ordem: number) => ({
    id, sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem, cargaKg: 60, repeticoes: 8, observacao: null,
    duracaoSegundos: null, distanciaMetros: null, intensidade: null,
  }) as SerieComSegmentos;
  let responder!: (gravou: boolean) => void;
  await act(async () => {
    r = TestRenderer.create(createElement(SeriesRegistradasList, {
      series: [serie('sr1', 1), serie('sr2', 2)], trackingType: 'reps_load', realizado: false, bestSerieId: null, locale: 'pt-BR',
      onDeleteSerie: vi.fn(), onRemoverSegmento: vi.fn(), onUpdateSerie: vi.fn(),
      onRegistrarSegmento: () => new Promise<boolean>((resolve) => { responder = resolve; }),
    }));
  });

  await act(async () => { botoes('sessao.degrau.adicionar')[0].props.onPress(); });
  await act(async () => { todos('TextInput')[0].props.onChangeText('40'); });
  await act(async () => { todos('TextInput')[1].props.onChangeText('6'); });
  await act(async () => { botoes('common.ok')[0].props.onPress(); });
  // Com o form da primeira aberto, o único "adicionar" que resta é o da segunda.
  await act(async () => { botoes('sessao.degrau.adicionar').at(-1)!.props.onPress(); });
  await act(async () => { responder(true); });

  expect(todos('TextInput')).toHaveLength(2);
});
