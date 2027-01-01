import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';

import { RelatorioDoCicloScreen } from './RelatorioDoCicloScreen';

/** #273 B3: "1 dias de treino" e "Semanas 5 a 5". Com as traduções de verdade: o erro era de texto. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', async () => {
  const { translate } = await vi.importActual<typeof import('../../shared/i18n/core')>('../../shared/i18n/core');
  return { useLocale: () => idioma.atual, useT: () => (chave: string, v?: Record<string, string | number>) => translate(idioma.atual, chave, v) };
});

const um = { feitos: 1, previstos: 1, cumpridos: 1, percentual: 100 };
const relatorio = (aderencia: object) => ({
  nome: 'Ciclo', estado: 'encerrado', inicio: '2026-11-02', fim: '2026-12-06', ate: '2026-12-06', semanasDecorridas: 5, totalSemanas: 5, aderencia,
  semanas: [], totalSeries: 1, volume: [{ grupo: 'Peito', series: 1 }], cargas: [], medidas: [], fotos: [],
  blocos: [{ id: 'd', nome: 'Deload', objetivo: 'deload', semanaInicial: 5, semanaFinal: 5, series: 1, futuro: false, ...um }],
}) as unknown as RelatorioDoCiclo;

async function textos(aderencia: object, locale: 'pt-BR' | 'en-US' = 'pt-BR'): Promise<string> {
  idioma.atual = locale;
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<RelatorioDoCicloScreen carregar={async () => relatorio(aderencia)} onVoltar={vi.fn()} />); });
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')).join('\n');
}

describe('RelatorioDoCicloScreen — singular', () => {
  it('bloco de uma semana só diz "Semana 5"', async () => {
    const tudo = await textos(um);
    expect(tudo).toContain('\nSemana 5\n');
    expect(tudo).not.toContain('Semanas 5 a 5');
  });

  it('um dia, uma série: sem plural', async () => {
    const tudo = await textos(um);
    expect(tudo).toContain('1 de 1 dia de treino previsto cumprido (100%)');
    expect(tudo).toContain('1 dia com treino no ciclo');
    expect(tudo).toContain('1 série válida no ciclo');
    expect(tudo).not.toMatch(/\b1 (dias|séries)\b/);
  });

  it.each([[{ feitos: 1, percentual: null }], [{ feitos: 1, percentual: null, indisponivel: true }]])('aderência sem percentual: "1 dia de treino"', async (aderencia) => {
    expect(await textos(aderencia)).toMatch(/^1 dia de treino[.;]/m);
  });

  it('em inglês também', async () => {
    const tudo = await textos(um, 'en-US');
    expect(tudo).toContain('\nWeek 5\n');
    expect(tudo).toContain('1 day with a workout in the cycle');
    expect(tudo).not.toMatch(/\b1 (days|sets|valid sets)\b/);
  });
});
