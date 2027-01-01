import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VinculosAcompanhamentoSection } from './VinculosAcompanhamentoSection';

/** "Encerrar vínculo" ficava logo abaixo da conversa, igual aos outros botões: agora é vermelho e fica numa seção no fim. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'android' }, AccessibilityInfo: { announceForAccessibility: vi.fn() },
}));
vi.mock('../chat-acompanhamento/ConversaAcompanhamento', () => ({ ConversaAcompanhamento: host('Conversa') }));
vi.mock('../chat-acompanhamento/HistoricosPreservados', () => ({ HistoricosPreservados: host('Historicos') }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../prescricoes/ConsultarResumoAcompanhamento', () => ({ ConsultarResumoAcompanhamento: () => null }));
vi.mock('../prescricoes/PecasDivulgacaoAcompanhamento', () => ({ PecasDivulgacaoAcompanhamento: () => null }));
vi.mock('./CompartilhamentoItensVinculo', () => ({ CompartilhamentoItensVinculo: () => null }));
vi.mock('./CompartilhamentoSessoesVinculo', () => ({ CompartilhamentoSessoesVinculo: () => null, retornoApiDe: () => undefined }));
vi.mock('./RelatorioCicloVinculo', () => ({ RelatorioCicloVinculo: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => chave }));

const ativo: RegistroVinculoAcompanhamento = {
  id: 'v1', nome: 'Ana Personal', papel: 'aluno', estado: 'ativo', iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const encerrar = vi.fn();
let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const ordem = () => r.root.findAll((n) => ['Conversa', 'Historicos', 'Text'].includes(n.type as unknown as string))
  .map((n) => ((n.type as unknown) === 'Text' ? n.props.children as unknown : n.type as unknown));
const estilo = (no: { props: Record<string, unknown> }) => {
  const s = typeof no.props.style === 'function' ? (no.props.style as (e: object) => unknown)({ pressed: false }) : no.props.style;
  return Object.assign({}, ...[s].flat(5).filter(Boolean)) as Record<string, unknown>;
};
const botao = (texto: string) => nos('Pressable').find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const tocar = (texto: string) => act(async () => { (botao(texto).props.onPress as () => void)(); });

beforeEach(async () => {
  encerrar.mockReset();
  const api = { consultar: async (papel: PapelNoVinculo) => (papel === 'aluno' ? [ativo] : []), encerrar };
  await act(async () => {
    r = TestRenderer.create(createElement(VinculosAcompanhamentoSection, { api, chat: {} } as unknown as Parameters<typeof VinculosAcompanhamentoSection>[0]));
  });
  await tocar('Consultar vínculos');
});

describe('Encerrar vínculo', () => {
  it('fica depois da conversa, de atualizar e dos históricos, em vermelho', () => {
    const acao = ordem().indexOf('Encerrar vínculo · Ana Personal');
    for (const antes of ['Conversa', 'Atualizar vínculos', 'Historicos']) expect(acao).toBeGreaterThan(ordem().indexOf(antes));
    expect(estilo(botao('Encerrar vínculo · Ana Personal')).borderColor).toBe('error');
  });

  it('na confirmação, "Manter vínculo" vem primeiro e só o encerrar é vermelho', async () => {
    await tocar('Encerrar vínculo · Ana Personal');
    expect(encerrar).not.toHaveBeenCalled();
    expect(ordem().indexOf('Manter vínculo')).toBeLessThan(ordem().indexOf('Confirmar encerramento'));
    expect(estilo(botao('Manter vínculo')).borderColor).not.toBe('error');
    expect(estilo(botao('Confirmar encerramento')).borderColor).toBe('error');
  });

  it('depois de encerrar, diz ali mesmo que encerrou', async () => {
    encerrar.mockResolvedValue({ ...ativo, estado: 'encerrado', encerradoEm: '2026-11-27T14:00:00Z', encerradoPor: 'aluno' });
    await tocar('Encerrar vínculo · Ana Personal');
    await tocar('Confirmar encerramento');
    expect(ordem()).toContain('Vínculo encerrado · Ana Personal');
    expect(botao('Encerrar vínculo · Ana Personal')).toBeUndefined();
  });

  it('se falhar, avisa e deixa tentar de novo', async () => {
    encerrar.mockRejectedValue(new Error('sem rede'));
    await tocar('Encerrar vínculo · Ana Personal');
    await tocar('Confirmar encerramento');
    expect(ordem()).toContain('Não foi possível confirmar o encerramento. Tente novamente.');
    expect(botao('Confirmar encerramento').props.disabled).toBe(false);
  });
});

it('o vínculo não é um cartão dentro do cartão: só o de fora tem fundo', () => {
  expect(nos('View').map((n) => estilo(n).backgroundColor).filter(Boolean)).toEqual(['card']);
});
