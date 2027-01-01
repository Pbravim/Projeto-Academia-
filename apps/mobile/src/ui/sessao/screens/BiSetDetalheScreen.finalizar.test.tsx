import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { BiSetDetalheScreen } from './BiSetDetalheScreen';

/** #165: no bi-set, "Finalizar sessão" ficava colado em "Concluir exercício" e os nomes saíam cortados. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

const LONGO = 'Elevacao Lateral com Halteres no Banco Inclinado';
const OUTRO = 'Elevacao Frontal com Barra';
const item = (id: string, nomeSnapshot: string, comSerie = false) => ({
  sessaoExercicio: {
    id, sessaoTreinoId: 's1', exercicioId: id, ordem: 0, nomeSnapshot, grupoMuscularSnapshot: 'Ombros', categoriaSnapshot: 'Isolado',
    equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false, seriesRecomendadas: 3,
    execucoesRecomendadas: 8, cargaPadrao: 10, tempoDescansoSegundos: 60, metodo: 'normal', grupoId: 'g1', trackingTypeSnapshot: 'reps_load',
  },
  series: comSerie ? [{ id: `sr-${id}`, sessaoExercicioId: id, tipoSerie: 'valida', ordem: 1, cargaKg: 10, repeticoes: 8 }] : [],
  mediaOnline: null, mediaLocal: null,
});

async function montar(comSerie = false): Promise<ReactTestRenderer> {
  const nada = vi.fn(async () => {});
  const props = {
    grupoItens: [item('se1', LONGO, comSerie), item('se2', OUTRO, comSerie)], grupoColor: '#123456', sugestoes: {}, isLastExercicio: true, canFinalizar: true,
    onRegistrarSeriesEmLote: nada, onDeleteSeries: nada, onToggleRealizadoGrupo: nada, onAbrirSubstituicao: nada, onAtualizarMetodo: nada,
    onRegistrarSegmento: nada, onRemoverSegmento: nada, onProximoExercicio: nada, onFinalizarSessao: nada, onBack: nada,
  } as unknown as Parameters<typeof BiSetDetalheScreen>[0];
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(BiSetDetalheScreen, props)); });
  return r;
}
const texto = (n: ReactTestInstance) => [n.props.children].flat().join('');
const Texts = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text');

describe('BiSetDetalheScreen — igual à tela de um exercício (#165)', () => {
  it('uma linha separa "Concluir exercício" de "Finalizar sessão"', async () => {
    const r = await montar();
    const ordem = r.root.findAll((n) => typeof n.type === 'string').flatMap((n) => {
      if (n.props.testID === 'separador-navegacao') return ['separador'];
      const t = (n.type as unknown) === 'Text' ? texto(n) : '';
      return ['sessao.common.concluirExercicioBtn', 'sessao.common.finalizarSessao'].includes(t) ? [t] : [];
    });
    expect(ordem).toEqual(['sessao.common.concluirExercicioBtn', 'separador', 'sessao.common.finalizarSessao']);
    expect(r.root.find((n) => (n.type as unknown) === 'View' && n.props.testID === 'separador-navegacao').props.style.marginVertical)
      .toBeGreaterThanOrEqual(12);
  });

  it('os nomes quebram linha em vez de serem cortados', async () => {
    const nomes = Texts(await montar()).filter((n) => texto(n).includes('Elevação'));
    expect(nomes.length).toBeGreaterThanOrEqual(4);
    expect(nomes.map((n) => n.props.numberOfLines)).toEqual(nomes.map(() => undefined));
  });

  it('nas séries registradas cada linha traz o nome inteiro: "Elevação" servia para os dois', async () => {
    const r = await montar(true);
    const vistos = Texts(r).filter((n) => n.props.numberOfLines === undefined).map(texto);
    // Cabeçalho, formulário e linha da série; no cabeçalho o segundo nome vem com "+ ".
    expect(vistos.filter((t) => t.endsWith('Elevação Lateral com Halteres no Banco Inclinado'))).toHaveLength(3);
    expect(vistos.filter((t) => t.endsWith('Elevação Frontal com Barra'))).toHaveLength(3);
    expect(vistos).not.toContain('Elevacao');
  });
});
