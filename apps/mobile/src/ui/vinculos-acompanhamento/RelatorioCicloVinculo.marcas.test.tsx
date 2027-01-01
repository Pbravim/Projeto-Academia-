import type { RelatorioCicloRecebido } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RelatoriosCicloClient } from '../../infrastructure/plano/RelatoriosCicloApi';

import { RelatorioCicloVinculo } from './RelatorioCicloVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/components/SecondaryButton', () => ({
  SecondaryButton: (props: { label: string; onPress: () => void }) => createElement('Botao', props),
}));

const nada = { feitos: 3, previstos: 0, cumpridos: 0, percentual: null };
const linha = (nome: string, semanaFinal: number) =>
  ({ nome, objetivo: 'livre' as const, semanaInicial: 1, semanaFinal, series: 1, futuro: false, ...nada });
const recebido: RelatorioCicloRecebido = {
  planoId: 'p', versao: 2, nomePlano: 'Ciclo', atualizadoEm: '2027-02-09T12:00:00.000Z', estado: 'em-andamento',
  inicio: '2027-01-04', fim: null, ate: '2027-02-09', semanasDecorridas: 2, totalSemanas: null, aderencia: nada,
  semanas: [{ numero: 1, parcial: false, ...nada }], blocos: [linha('C ⤼', 1), linha('A ↩?', 4)],
  totalSeries: 0, volume: [], cargas: [], medidas: [],
};

async function ver(locale: string) {
  idioma.atual = locale;
  const api = { recebidos: vi.fn().mockResolvedValue({ compartilhando: true, relatorios: [recebido] }) } as unknown as RelatoriosCicloClient;
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<RelatorioCicloVinculo api={api} vinculoId="v" papel="personal" ativo />); });
  await act(async () => { r.root.find((n) => (n.type as unknown) === 'Botao').props.onPress(); });
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')).join('\n');
}

describe('relatório no app do personal: marcas das linhas por bloco', () => {
  it.each([
    ['pt-BR', 'A (antes da mudança do plano): não disponível', 'C (antes de onde o aluno continuou)', 'Aderência: não disponível'],
    ['en-US', 'A (before the plan change): not available', 'C (before where the client continued)', 'Adherence: not available'],
  ])('traduz no idioma da tela (%s)', async (locale, anterior, pulado, total) => {
    const saida = await ver(locale);
    expect(saida).toContain(anterior);
    expect(saida).toContain(pulado);
    expect(saida).toContain(total);
    expect(saida).not.toMatch(/[↩⤼]/);
  });
});
