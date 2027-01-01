import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardFeature } from './DashboardFeature';

/** Excluir uma sessão do histórico: qualquer uma do treino escolhido, com a tela de sessões de verdade. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Modal: host('Modal'),
  StyleSheet: { create: (s: unknown) => s }, BackHandler: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../shared/i18n', () => ({
  useT: () => (chave: string, v?: Record<string, unknown>) => (v ? `${chave} ${Object.values(v).join('|')}` : chave), useLocale: () => 'pt-BR',
}));
vi.mock('../shared/i18n/formatters', () => ({ formatMediumDate: (iso: string) => iso.slice(0, 10), formatNumber: (n: number) => String(n) }));
vi.mock('../shared/components/ExportFormatDialog', () => ({ ExportFormatDialog: host('ExportFormatDialog') }));
vi.mock('./screens/DashboardScreen', () => ({ DashboardScreen: host('DashboardScreen') }));
vi.mock('./screens/RecordesPessoaisScreen', () => ({ RecordesPessoaisScreen: host('RecordesPessoaisScreen') }));
vi.mock('./screens/TreinoEvolucaoScreen', () => ({ TreinoEvolucaoScreen: host('TreinoEvolucaoScreen') }));

const sessao = (id: string, dia: string) => ({
  id, dataHoraInicio: `${dia}T10:00:00.000Z`, dataHoraFim: null, duracaoMin: 40, volumeTotal: 500, melhorOrm: 80, arquivado: false,
});
const historico = () => ({
  recordesPessoais: [],
  evolucaoPorTreino: [
    { treinoId: 't1', treinoNome: 'Nome antigo', sessoes: [sessao('antiga', '2026-01-01')], sessoesArquivadas: [] },
    {
      treinoId: 't1', treinoNome: 'Nome novo', sessoes: [sessao('nova', '2026-03-03')],
      sessoesAnteriores: [sessao('anterior', '2026-02-02')], sessoesArquivadas: [],
    },
  ],
});
const getDashboardStats = { execute: vi.fn(async () => historico()) };
const deletarSessao = { execute: vi.fn(async (_id: string) => {}) };
const dependencies = {
  getDashboardStats, deletarSessao, logger: { error: () => {} },
} as unknown as Parameters<typeof DashboardFeature>[0]['dependencies'];

let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const textos = () => nos('Text').map((n) => [n.props.children].flat(3).join(''));
const botao = (rotulo: string) => nos('Pressable').find((n) => n.props.accessibilityLabel === rotulo);
const gerenciar = async (nome: string) => {
  await act(async () => { r = TestRenderer.create(createElement(DashboardFeature, { dependencies })); });
  await act(async () => { nos('DashboardScreen')[0].props.onGerenciarSessoes('t1', nome); });
};
const EXCLUIR = 'dashboard.gerenciarSessoes.excluirSessaoLabel';

describe('DashboardFeature: excluir uma sessão do histórico', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('mostra as sessões do treino que foi tocado, também quando outro cartão tem o mesmo treino por trás', async () => {
    await gerenciar('Nome novo');
    expect(textos()).toContain('2026-03-03');
    expect(textos()).not.toContain('2026-01-01');
  });

  it('uma sessão mais antiga que as dez do gráfico pode ser excluída; confirmada, tudo é lido de novo', async () => {
    await gerenciar('Nome novo');
    const excluir = botao(`${EXCLUIR} 2026-02-02`);
    expect(excluir?.props.accessibilityRole).toBe('button');
    await act(async () => { excluir!.props.onPress(); });
    expect(deletarSessao.execute).not.toHaveBeenCalled();

    const leituras = getDashboardStats.execute.mock.calls.length;
    const confirmar = nos('Modal')[0].findAll((n) => (n.type as unknown) === 'Pressable').at(-1)!;
    await act(async () => { confirmar.props.onPress(); });

    expect(deletarSessao.execute.mock.calls).toEqual([['anterior']]);
    expect(getDashboardStats.execute.mock.calls.length).toBe(leituras + 1);
  });

  it('os botões de cada sessão têm alvo de toque de 48 e dizem de que dia é a sessão', async () => {
    await gerenciar('Nome novo');
    for (const rotulo of [`${EXCLUIR} 2026-03-03`, 'dashboard.gerenciarSessoes.arquivarSessaoLabel 2026-03-03']) {
      const estilo = Object.assign({}, ...botao(rotulo)!.props.style({ pressed: false }).filter(Boolean));
      expect(estilo.minHeight).toBeGreaterThanOrEqual(48);
    }
  });
});
