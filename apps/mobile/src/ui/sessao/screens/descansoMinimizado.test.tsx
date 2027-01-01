import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';

import { BiSetDetalheScreen } from './BiSetDetalheScreen';
import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('RestTimerBanner') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: () => {} }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

const exercicio = (id: string, grupoId: string | null) => ({
  id, sessaoTreinoId: 's1', exercicioId: id, ordem: 0, nomeSnapshot: id, grupoMuscularSnapshot: 'Peito', categoriaSnapshot: '',
  equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false, seriesRecomendadas: 3,
  execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 60, metodo: 'normal', grupoId, trackingTypeSnapshot: 'reps_load',
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: null, substituicaoMotivo: null, nomeOriginalSnapshot: null,
}) as SessaoExercicioPrimitives;
const registrar = vi.fn(async () => undefined);

const telas: [string, string, () => ReactNode][] = [
  ['exercício', 'sessao.detalhe.registrarSerieBtn', () => createElement(ExercicioDetalheScreen, {
    sessaoExercicio: exercicio('a', null), series: [], sugestao: null, mediaOnline: null, mediaLocal: null, onRegistrarSerie: registrar,
  } as unknown as Parameters<typeof ExercicioDetalheScreen>[0])],
  ['bi-set', 'sessao.biset.registrarBtn', () => createElement(BiSetDetalheScreen, {
    grupoItens: ['a', 'b'].map((id) => ({ sessaoExercicio: exercicio(id, 'g'), series: [], mediaOnline: null, mediaLocal: null })),
    grupoColor: '#16a34a', sugestoes: {}, onRegistrarSeriesEmLote: registrar,
  } as unknown as Parameters<typeof BiSetDetalheScreen>[0])],
];
const tipo = (nome: string) => (n: ReactTestInstance) => (n.type as unknown) === nome;

describe('descanso depois de registrar a série', () => {
  it.each(telas)('%s: começa pequeno, sem cobrir carga e repetições, e abre com um toque', async (_nome, rotulo, tela) => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<>{tela()}</>); });
    const botao = r.root.findAll(tipo('Pressable')).find((n) => n.findAll(tipo('Text')).some((f) => f.props.children === rotulo))!;
    await act(async () => { await botao.props.onPress(); });
    const descanso = () => r.root.find(tipo('RestTimerBanner'));
    const rolar = () => act(async () => { r.root.findAll(tipo('ScrollView')).find((n) => n.props.onScrollBeginDrag)!.props.onScrollBeginDrag(); });
    expect(descanso().props.minimized).toBe(true);
    // Aberto pela pessoa, recolhe sempre que ela volta a rolar — inclusive se já tinha rolado com ele pequeno.
    await rolar();
    for (const vez of [1, 2]) {
      await act(async () => { descanso().props.onToggleMinimized(); });
      expect(descanso().props.minimized, `abrir ${vez}`).toBe(false);
      await rolar();
      expect(descanso().props.minimized, `rolar ${vez}`).toBe(true);
    }
  });
});
