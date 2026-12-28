import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** #167: a tela de detalhe mostra o aviso com o texto da série apagada e o botão Desfazer. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  ScrollView: host('ScrollView'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_t: string, v: string) => v }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveThumbSource: () => null,
  resolveThumbSourceOrPlaceholder: () => ({ uri: 'placeholder' }),
}));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: host('AddExercicioSection') }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: host('SubstituirExercicioModal') }));
vi.mock('./BiSetDetalheScreen', () => ({ BiSetDetalheScreen: host('BiSetDetalheScreen') }));
vi.mock('./ExercicioDetalheScreen', () => ({ ExercicioDetalheScreen: host('ExercicioDetalheScreen') }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  useLocale: () => 'pt-BR',
}));

const serie = {
  id: 'b', sessaoExercicioId: 'se1', ordem: 2, tipoSerie: 'valida', cargaKg: 50, repeticoes: 8,
  observacao: 'pegada fechada', duracaoSegundos: null, distanciaMetros: null, intensidade: null,
};

function textos(renderer: ReactTestRenderer): string {
  return renderer.root.findAll((n) => n.type === ('Text' as never)).map((n) => [n.props.children].flat().join('')).join('|');
}

async function abrirDetalhe(exclusoes: unknown[], onDesfazer = vi.fn()) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(SessaoAtivaScreen, {
      detalhe: {
        sessao: { id: 's1', dataHoraInicio: '2026-05-21T10:00:00.000Z' },
        exercicios: [{
          sessaoExercicio: { id: 'se1', exercicioId: 'ex1', grupoId: null, metodo: 'normal', trackingTypeSnapshot: 'reps_load' },
          series: [], mediaOnline: null, mediaLocal: null,
        }],
      },
      sugestoes: {},
      candidatosSubstituicao: [],
      sessaoExercicioSubstituindo: null,
      exclusoesPendentes: exclusoes,
      onDesfazerExclusao: onDesfazer,
    } as never));
  });
  await act(async () => { renderer.root.findByType('ExercicioCard' as never).props.onPress(); });
  return renderer;
}

describe('SessaoAtivaScreen — aviso de série apagada (#167)', () => {
  it('mostra a série apagada e desfaz ao tocar em Desfazer', async () => {
    const onDesfazer = vi.fn();
    const renderer = await abrirDetalhe([{ id: '1', series: [serie], falhou: false }], onDesfazer);

    expect(textos(renderer)).toContain('sessao.desfazer.apagada');
    expect(textos(renderer)).toContain('50 kg × 8');
    expect(textos(renderer)).toContain('pegada fechada');

    const botao = renderer.root.findAll((n) => n.type === ('Pressable' as never))[0];
    await act(async () => { botao.props.onPress(); });
    expect(onDesfazer).toHaveBeenCalledWith('1');
  });

  it('não mostra aviso de série de outro exercício', async () => {
    const renderer = await abrirDetalhe([{ id: '1', series: [{ ...serie, sessaoExercicioId: 'outro' }], falhou: false }]);
    expect(textos(renderer)).not.toContain('sessao.desfazer');
  });
});
