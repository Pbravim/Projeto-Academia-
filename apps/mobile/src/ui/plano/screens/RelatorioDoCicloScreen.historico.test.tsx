import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';

import { RelatorioDoCicloScreen } from './RelatorioDoCicloScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  useLocale: () => 'pt-BR',
}));

const semPrevisto = { feitos: 3, previstos: 0, cumpridos: 0, percentual: null, indisponivel: true as const };
const linha = { objetivo: 'livre' as const, series: 0, futuro: false, semanaInicial: 1, semanaFinal: 1 };
const RELATORIO: RelatorioDoCiclo = {
  nome: 'Ciclo', estado: 'em-andamento', contaDesdeOInicio: true, inicio: '2027-01-04', fim: null, ate: '2027-02-09',
  semanasDecorridas: 6, totalSemanas: null, aderencia: semPrevisto,
  semanas: [{ numero: 1, blocoId: 'x', parcial: false, ...semPrevisto }],
  blocos: [
    { ...linha, id: 'c', nome: 'C', antesDaPosicao: true, feitos: 0, previstos: 0, cumpridos: 0, percentual: null },
    { ...linha, id: 'x', nome: 'A', anterior: true, ...semPrevisto },
  ],
  totalSeries: 0, volume: [], cargas: [], medidas: [], fotos: [],
};

describe('relatório do aluno que teve a posição mudada', () => {
  it('diz desde quando conta, não inventa aderência nem semanas para o que ficou antes', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<RelatorioDoCicloScreen carregar={async () => RELATORIO} onVoltar={vi.fn()} />); });
    const textos = (testID?: string) => (testID ? r.root.find((n) => (n.type as unknown) === 'View' && n.props.testID === testID) : r.root)
      .findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
    expect(textos()).toContain('plano.relatorio.contaDesdeOInicio');
    expect(textos()).toContain('plano.relatorio.aderenciaIndisponivel:{"feitos":3}');
    expect(textos('relatorio-semana-1')).toContain('plano.relatorio.semanaIndisponivel:{"feitos":3}');
    expect(textos('relatorio-bloco-c')).toEqual(['C', 'plano.relatorio.antesDaPosicao']);
    expect(textos('relatorio-bloco-x')[0]).toBe('plano.relatorio.blocoAnterior:{"nome":"A"}');
  });
});
