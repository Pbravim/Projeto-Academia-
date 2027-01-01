import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ResumoFicha } from '../prescricoes/PrescricaoUi';
import { ExercicioCard } from '../sessao/components/ExercicioCard';
import { ExercicioHeader } from '../sessao/components/ExercicioHeader';
import { AderenciaCard } from '../shared/components/AderenciaCard';

/** #170: nomes que ainda saíam como o catálogo guarda, sem acento. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('./components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null }));
vi.mock('../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

async function textos(elemento: ReactElement): Promise<string[]> {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(elemento); });
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
}
const sessaoExercicio = {
  id: 'se1', realizado: false, seriesRecomendadas: 3, metodo: 'normal', grupoMuscularSnapshot: 'Triceps', categoriaSnapshot: 'Isolado',
  equipamentoSnapshot: null, nomeSnapshot: 'Supino', nomeOriginalSnapshot: 'Triceps na Polia',
};

describe('nome de exercício sempre com acento (#170)', () => {
  it('no aviso de troca do cartão e do cabeçalho da sessão', async () => {
    const cartao = { sessaoExercicio, series: [], mediaLocal: null, mediaOnline: null, onPress: vi.fn() } as unknown as Parameters<typeof ExercicioCard>[0];
    expect(await textos(<ExercicioCard {...cartao} />)).toContain('↔ Tríceps na Polia');
    const cabecalho = { sessaoExercicio, onBack: vi.fn(), onAbrirSubstituicao: vi.fn() } as unknown as Parameters<typeof ExercicioHeader>[0];
    expect(await textos(<ExercicioHeader {...cabecalho} />)).toContain('↔ Tríceps na Polia');
  });

  it('na ficha enviada pelo personal', async () => {
    const ficha = {
      nome: 'Ficha A', versao: 1, autor: { nome: 'Pat' }, aluno: { nome: 'Lu' }, exercicios: [{ id: 'e1', nome: 'Elevacao Lateral', tipo: 'reps_load' }],
    } as unknown as Parameters<typeof ResumoFicha>[0]['ficha'];
    expect(await textos(<ResumoFicha ficha={ficha} />)).toContain('Elevação Lateral');
  });

  it('os dias da semana da aderência vêm das traduções ("Sab" estava fixo em português sem acento)', async () => {
    const semanal = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom'].map((label) => ({ label, totalSessoes: 0, isToday: false }));
    const vistos = await textos(<AderenciaCard semanal={semanal} mensal={[]} anual={[]} />);
    expect(vistos).toContain('treinos.plano.dia.sab');
    expect(vistos).not.toContain('Sab');
  });
});
