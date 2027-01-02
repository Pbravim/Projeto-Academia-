import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { UpdateSerieUseCase } from '../../../application/sessoes/use-cases/UpdateSerieUseCase';
import { SerieRegistrada } from '../../../domain/sessoes/entities/SerieRegistrada';

import { SeriesRegistradasList } from './SeriesRegistradasList';

/** #315: editar uma série não apaga a observação; um toque na série abre a edição. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('./PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('./SerieEditor', () => ({ SerieEditor: host('SerieEditor') }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));

const serie = SerieRegistrada.create({
  id: 'sr1', sessaoExercicioId: 'se1', ordem: 1, cargaKg: 60, repeticoes: 8, observacao: 'ombro incomodou',
}).toPrimitives();

/** Use case real; os repositórios só guardam o que o `update` receberia. */
function casoDeUso() {
  const update = vi.fn().mockResolvedValue(undefined);
  const useCase = new UpdateSerieUseCase({
    serieRegistradaRepository: { findById: async () => ({ toPrimitives: () => serie }), update } as never,
    sessaoExercicioRepository: { findById: async () => ({ toPrimitives: () => ({ sessaoTreinoId: 's1' }) }) } as never,
    sessaoTreinoRepository: { findById: async () => ({ isAtiva: () => true }) } as never,
  });
  return { update, useCase };
}

async function render(onUpdateSerie: (input: never) => Promise<boolean>, realizado = false) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      createElement(SeriesRegistradasList, {
        series: [serie], trackingType: 'reps_load', realizado, bestSerieId: null, locale: 'pt-BR',
        onDeleteSerie: vi.fn(), onUpdateSerie: onUpdateSerie as never,
        onRegistrarSegmento: vi.fn(), onRemoverSegmento: vi.fn(),
      }),
    );
  });
  return r;
}

const linha = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.onLongPress != null)[0]!;
const editor = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'SerieEditor');

describe('SeriesRegistradasList — edição da série (#315)', () => {
  it('um toque abre a edição, como o toque longo', async () => {
    const r = await render(vi.fn());
    expect(editor(r)).toHaveLength(0);
    await act(async () => { linha(r).props.onPress(); });
    expect(editor(r)).toHaveLength(1);
  });

  it('com o exercício concluído, o toque não abre a edição', async () => {
    const r = await render(vi.fn(), true);
    await act(async () => { linha(r).props.onPress(); });
    expect(editor(r)).toHaveLength(0);
  });

  it('salvar a edição mantém a observação gravada', async () => {
    const { update, useCase } = casoDeUso();
    const r = await render(async (input) => { await useCase.execute(input); return true; });
    await act(async () => { linha(r).props.onLongPress(); });
    await act(async () => { editor(r)[0]!.props.onSave(); });
    expect(update).toHaveBeenCalledWith('sr1', { cargaKg: 60, repeticoes: 8, observacao: 'ombro incomodou' });
  });
});
