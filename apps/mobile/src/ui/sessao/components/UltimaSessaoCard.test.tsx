import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import type { SerieParaPR } from '../../../domain/progressao/personalRecords';

import { SessaoProgressaoContext } from './SessaoProgressaoContext';
import { UltimaSessaoCard } from './UltimaSessaoCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => {
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, options?: Record<string, unknown>) => (options?.data ? `${key}:${String(options.data)}` : key),
}));
vi.mock('../hooks/useHistoricoAnteriorDaSessao', () => ({ useHistoricoAnteriorDaSessao: () => ({ historico: null }) }));

const sessao = (id: string, data: string, series: [number, number][]): ExecucaoExercicio => ({
  sessaoTreinoId: id, dataExecucao: data, nomeSnapshot: 'Supino',
  series: series.map(([cargaKg, repeticoes], i) => ({ id: `${id}-${i}`, ordem: i + 1, cargaKg, repeticoes, tipoSerie: 'valida' as const, observacao: null })),
});

const HISTORICO = [
  sessao('s2', '2026-12-24T12:00:00Z', [[60, 8], [60, 7]]),
  sessao('s1', '2026-12-17T12:00:00Z', [[57.5, 8]]),
];

async function render(historico: ExecucaoExercicio[] | undefined, series: SerieParaPR[] = []): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  const mapa = historico ? new Map([['se-1', historico]]) : null;
  await act(async () => {
    renderer = TestRenderer.create(
      createElement(SessaoProgressaoContext.Provider, { value: mapa },
        createElement(UltimaSessaoCard, { sessaoExercicioId: 'se-1', series, locale: 'pt-BR' })),
    );
  });
  return renderer;
}

const textos = (renderer: ReactTestRenderer): string[] =>
  renderer.root.findAllByType('Text' as never).map((n) => [n.props.children].flat().filter((x) => typeof x === 'string').join(''));

describe('UltimaSessaoCard', () => {
  it('não aparece sem histórico do exercício', async () => {
    expect((await render(undefined)).toJSON()).toBeNull();
    expect((await render([])).toJSON()).toBeNull();
  });

  it('mostra a data e as séries da última sessão, com a 1ª marcada para superar', async () => {
    const vistos = textos(await render(HISTORICO));

    expect(vistos).toContain('progressao.ultimaSessao:24/12');
    expect(vistos).toContain('60 kg × 8');
    expect(vistos).toContain('60 kg × 7');
    expect(vistos.filter((x) => x === 'progressao.superar')).toHaveLength(1);
  });

  it('depois de registrar a 1ª série, a marca passa para a 2ª', async () => {
    const renderer = await render(HISTORICO, [{ id: 'h1', ordem: 1, cargaKg: 62.5, repeticoes: 8, tipoSerie: 'valida' }]);
    const linhas = renderer.root.findAllByType('View' as never)
      .filter((n) => textos({ root: n } as unknown as ReactTestRenderer).includes('progressao.superar') && n.findAllByType('View' as never).length === 1);

    expect(textos({ root: linhas[0] } as unknown as ReactTestRenderer)).toContain('60 kg × 7');
  });

  it('as sessões anteriores só aparecem depois do toque, e somem no segundo', async () => {
    const renderer = await render(HISTORICO);
    expect(textos(renderer).some((x) => x.includes('57,5 kg × 8'))).toBe(false);

    const botao = renderer.root.findByType('Pressable' as never);
    await act(async () => { botao.props.onPress(); });
    expect(textos(renderer)).toContain('progressao.ocultarAnteriores');
    expect(textos(renderer).some((x) => x.includes('57,5 kg × 8'))).toBe(true);

    await act(async () => { botao.props.onPress(); });
    expect(textos(renderer)).toContain('progressao.verAnteriores');
    expect(textos(renderer).some((x) => x.includes('57,5 kg × 8'))).toBe(false);
  });

  it('com uma sessão só no histórico não oferece "ver anteriores"', async () => {
    const renderer = await render([HISTORICO[0]]);

    expect(renderer.root.findAllByType('Pressable' as never)).toHaveLength(0);
  });
});
