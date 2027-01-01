import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { GerenciarSessoesScreen } from './GerenciarSessoesScreen';

/** Centenas de sessões: só as que aparecem são montadas, com as mesmas ações de sempre. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Modal: host('Modal'),
  /** Monta só o começo, como a lista de verdade antes de rolar. */
  FlatList: (p: { data: unknown[]; renderItem: (i: { item: unknown; index: number }) => ReactNode; keyExtractor: (i: unknown) => string;
    ListHeaderComponent: ReactNode; ListFooterComponent: ReactNode }) => createElement('FlatList', p as object,
    p.ListHeaderComponent, ...p.data.slice(0, 10).map((item, index) => createElement('Item', { key: p.keyExtractor(item) }, p.renderItem({ item, index }))),
    p.ListFooterComponent),
  StyleSheet: { create: (s: unknown) => s }, BackHandler: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string, v?: Record<string, unknown>) => (v ? `${chave} ${Object.values(v).join('|')}` : chave), useLocale: () => 'pt-BR',
}));
vi.mock('../../shared/i18n/formatters', () => ({ formatMediumDate: (iso: string) => iso, formatNumber: (n: number) => String(n) }));

const varias = (prefixo: string, n: number, arquivado = false) => Array.from({ length: n }, (_, i) => ({
  id: `${prefixo}-${i}`, dataHoraInicio: `${prefixo}-${i}`, dataHoraFim: null, duracaoMin: 40, volumeTotal: 500, melhorOrm: 80, arquivado,
}));
const acoes = { onArquivar: vi.fn(), onDesarquivar: vi.fn(), onDeletar: vi.fn(), onArquivarTodas: vi.fn(), onDeletarTodas: vi.fn(), onBack: vi.fn() };
const tela = (ativas: number, arquivadas: number) => createElement(GerenciarSessoesScreen, {
  treinoNome: 'Treino A', sessoes: varias('a', ativas), sessoesArquivadas: varias('q', arquivadas, true), ...acoes,
});

let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const montar = (ativas: number, arquivadas: number) => act(async () => { r = TestRenderer.create(tela(ativas, arquivadas)); });
const textos = () => nos('Text').map((n) => [n.props.children].flat(3).join(''));
const comTexto = (texto: string) => nos('Pressable').find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const tocar = (n: { props: Record<string, unknown> }) => act(async () => { (n.props.onPress as () => void)(); });
const P = 'dashboard.gerenciarSessoes.';

describe('GerenciarSessoesScreen: centenas de sessões', () => {
  it('não monta todas de uma vez, e cada uma tem chave própria', async () => {
    await montar(300, 40);
    expect(textos().filter((t) => /^a-\d+$/.test(t)).length).toBeLessThan(20);
    const { data, keyExtractor } = nos('FlatList')[0].props as { data: unknown[]; keyExtractor: (i: unknown) => string };
    expect(new Set(data.map(keyExtractor)).size).toBe(data.length);
    expect(data.length).toBeGreaterThanOrEqual(340);
  });

  it('as contagens e as ações em massa valem para todas, não só as montadas', async () => {
    await montar(300, 40);
    expect(textos()).toContain(`${P}sessoesAtivasTitle 300`);
    await tocar(comTexto(`${P}excluirTudoTitle 340`));
    const confirmar = nos('Modal')[0].findAll((n) => (n.type as unknown) === 'Pressable').at(-1)!;
    await tocar(confirmar);
    expect(acoes.onDeletarTodas.mock.calls[0][0]).toHaveLength(340);
  });

  it('excluir até sobrarem poucas não troca a lista no meio do uso, o que a faria voltar ao topo', async () => {
    await montar(300, 0);
    await act(async () => { r.update(tela(2, 0)); });
    expect(nos('FlatList')).toHaveLength(1);
    expect(textos()).toContain('a-1');
  });

  it('ativas e arquivadas aparecem na mesma ordem e com as mesmas ações, com poucas ou com muitas', async () => {
    const resumo = () => nos('Pressable').map((n) => n.props.accessibilityLabel).filter(Boolean);
    const esperado = ['arquivarSessaoLabel a-0', 'excluirSessaoLabel a-0', 'restaurarSessaoLabel q-0', 'excluirSessaoLabel q-0'].map((t) => P + t);
    await montar(1, 1);
    expect(nos('FlatList')).toHaveLength(0);
    expect(resumo()).toEqual(esperado);
    await montar(300, 0);
    await act(async () => { r.update(tela(1, 1)); });
    expect(resumo()).toEqual(esperado);
  });
});
