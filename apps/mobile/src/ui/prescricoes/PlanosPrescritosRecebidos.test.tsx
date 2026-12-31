import type { PlanoPrescritoRecebido } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { PlanosDoPersonal, SituacaoDoPlanoPrescrito } from '../../application/plano/PlanosPrescritos';

import { type AcoesPlanosPrescritos, iniciosPossiveis, PlanosPrescritosRecebidos } from './PlanosPrescritosRecebidos';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string, params?: Record<string, unknown>) => params ? `${key}(${Object.values(params).join(',')})` : key,
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const recebido = (situacao: SituacaoDoPlanoPrescrito, over: Partial<PlanoPrescritoRecebido> = {}) => ({
  id: 'prescrito-1', vinculoId: 'v', nomePersonal: 'Marina', versao: 2, publicadoEm: '2026-12-31T10:00:00.000Z', nome: 'Ciclo de verão',
  blocos: [{ nome: 'Base', objetivo: 'hipertrofia' as const, semanas: 4, regra: 'dupla' as const, dias: [{ dia: 'seg' as const, prescricaoId: 'f-a', nome: 'Treino A' }] }],
  situacao, ...over,
});
// Quinta-feira, 31/12/2026.
const QUINTA = new Date(2026, 11, 31, 9);

function acoes(dados: PlanosDoPersonal, over: Partial<Record<keyof AcoesPlanosPrescritos, ReturnType<typeof vi.fn>>> = {}) {
  return { recebidos: vi.fn(async () => dados), usar: vi.fn(async () => undefined), carregarFichas: vi.fn(async () => undefined), voltarPara: vi.fn(async () => undefined), ...over };
}

async function montar(api: ReturnType<typeof acoes>, hoje = QUINTA) {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<PlanosPrescritosRecebidos api={api as unknown as AcoesPlanosPrescritos} hoje={() => hoje} />); });
  const textoDe = (n: ReactTestInstance) => n.findAll((t) => (t.type as unknown) === 'Text').map((t) => [t.props.children].flat().join('')).join('');
  const rotulos = () => r.root.findAll((n) => (n.type as unknown) === 'Pressable').map(textoDe);
  return {
    rotulos,
    tocar: async (rotulo: string) => {
      const botao = r.root.findAll((n) => (n.type as unknown) === 'Pressable').find((n) => textoDe(n) === rotulo);
      if (!botao) throw new Error(`Sem botão "${rotulo}". Há: ${rotulos().join(' | ')}`);
      await act(async () => { await botao.props.onPress(); });
    },
    textos: () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')),
  };
}

describe('iniciosPossiveis', () => {
  it('oferece hoje e a próxima segunda', () => {
    expect(iniciosPossiveis(QUINTA)).toEqual([
      { data: '2026-12-31', rotulo: '31/12', segunda: false }, { data: '2027-01-04', rotulo: '04/01', segunda: true },
    ]);
    // Domingo: a segunda é amanhã.
    expect(iniciosPossiveis(new Date(2027, 0, 3, 23)).map((o) => o.data)).toEqual(['2027-01-03', '2027-01-04']);
  });

  it('numa segunda-feira, só hoje', () => {
    expect(iniciosPossiveis(new Date(2027, 0, 4, 8))).toEqual([{ data: '2027-01-04', rotulo: '04/01', segunda: true }]);
  });
});

describe('PlanosPrescritosRecebidos', () => {
  it('fechado, não consulta; aberto sem planos, explica', async () => {
    const api = acoes({ planos: [], guardados: [] });
    const tela = await montar(api);
    expect(api.recebidos).not.toHaveBeenCalled();
    await tela.tocar('Planos do personal');
    expect(tela.textos()).toContain('Seu personal ainda não publicou um plano em blocos para você.');
    expect(tela.textos()).not.toContain('Planos guardados');
  });

  it('plano novo: nada troca até o aluno escolher quando começa', async () => {
    const plano = recebido('novo');
    const api = acoes({ planos: [plano], guardados: [] });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    expect(tela.textos()).toEqual(expect.arrayContaining(['Personal · Marina', 'Ciclo de verão', 'treinos.plano.dia.seg · Treino A']));
    await tela.tocar('Usar este plano · Ciclo de verão');
    expect(api.usar).not.toHaveBeenCalled();
    expect(tela.rotulos()).toEqual(expect.arrayContaining(['Começar hoje · 31/12', 'Começar na segunda · 04/01', 'Cancelar']));

    await tela.tocar('Cancelar');
    expect(tela.rotulos()).toContain('Usar este plano · Ciclo de verão');
    expect(api.usar).not.toHaveBeenCalled();

    await tela.tocar('Usar este plano · Ciclo de verão');
    await tela.tocar('Começar na segunda · 04/01');
    expect(api.usar).toHaveBeenCalledWith(plano, '2027-01-04');
    expect(tela.textos()).toContain('Pronto. Seu plano foi atualizado.');
    // Lê de novo para mostrar a situação nova.
    expect(api.recebidos).toHaveBeenCalledTimes(2);
  });

  it('plano em uso não oferece ação', async () => {
    const tela = await montar(acoes({ planos: [recebido('em-uso')], guardados: [] }));
    await tela.tocar('Planos do personal');
    expect(tela.textos()).toContain('Em uso: é o seu plano atual.');
    expect(tela.rotulos().some((r) => r.startsWith('Usar este plano') || r.startsWith('Aplicar atualização'))).toBe(false);
  });

  it('versão nova: avisa o que é substituído e só aplica depois da confirmação', async () => {
    const plano = recebido('atualizacao');
    const api = acoes({ planos: [plano], guardados: [] });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    expect(tela.textos()).toContain('Seu personal publicou uma versão nova deste plano.');
    await tela.tocar('Aplicar atualização · Ciclo de verão');
    expect(tela.textos().some((t) => t.includes('o que você mudou neste plano é substituído'))).toBe(true);
    expect(api.usar).not.toHaveBeenCalled();
    await tela.tocar('Aplicar a versão nova');
    expect(api.usar).toHaveBeenCalledWith(plano, '2026-12-31');
  });

  it('plano guardado volta a ser usado depois da confirmação', async () => {
    const api = acoes({ planos: [recebido('em-uso')], guardados: [{ id: 'plano-padrao', nome: 'Meu plano', doPersonal: null }, { id: 'p2', nome: 'Ciclo antigo', doPersonal: 'Marina' }] });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    expect(tela.rotulos()).toEqual(expect.arrayContaining(['Voltar a usar · Meu plano', 'Voltar a usar · Ciclo antigo · Marina']));
    await tela.tocar('Voltar a usar · Meu plano');
    expect(api.voltarPara).not.toHaveBeenCalled();
    await tela.tocar('Voltar a usar este plano');
    expect(api.voltarPara).toHaveBeenCalledWith('plano-padrao');
    expect(tela.textos()).toContain('Pronto. Seu plano foi atualizado.');
  });

  it('plano do personal já usado e guardado: oferece voltar a usar, não usar de novo', async () => {
    const api = acoes({ planos: [{ ...recebido('guardado'), planoLocalId: 'prescrito:aluno:prescrito-1' }], guardados: [] });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    expect(tela.rotulos().some((r) => r.startsWith('Usar este plano'))).toBe(false);
    await tela.tocar('Voltar a usar · Ciclo de verão');
    await tela.tocar('Voltar a usar este plano');
    expect(api.voltarPara).toHaveBeenCalledWith('prescrito:aluno:prescrito-1');
    expect(api.usar).not.toHaveBeenCalled();
  });

  it('plano atual que chegou sem as fichas: explica e carrega depois da confirmação', async () => {
    const plano = recebido('sem-fichas');
    const api = acoes({ planos: [plano], guardados: [] });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    expect(tela.textos().some((t) => t.includes('ainda não estão neste aparelho'))).toBe(true);
    await tela.tocar('Carregar as fichas · Ciclo de verão');
    expect(tela.textos().some((t) => t.includes('Os blocos e os seus treinos ficam como estão'))).toBe(true);
    expect(api.carregarFichas).not.toHaveBeenCalled();
    await tela.tocar('Carregar as fichas');
    expect(api.carregarFichas).toHaveBeenCalledWith(plano);
    expect(api.usar).not.toHaveBeenCalled();
  });

  it('falha ao trocar mostra o erro e mantém a escolha aberta para tentar de novo', async () => {
    const api = acoes({ planos: [recebido('novo')], guardados: [] }, { usar: vi.fn().mockRejectedValueOnce(new Error('disco')).mockResolvedValue(undefined) });
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    await tela.tocar('Usar este plano · Ciclo de verão');
    await tela.tocar('Começar hoje · 31/12');
    expect(tela.textos()).toContain('Não foi possível trocar o plano. Tente novamente.');
    await tela.tocar('Começar hoje · 31/12');
    expect(api.usar).toHaveBeenCalledTimes(2);
    expect(tela.textos()).toContain('Pronto. Seu plano foi atualizado.');
  });

  it('falha ao consultar oferece nova tentativa', async () => {
    const api = acoes({ planos: [recebido('novo')], guardados: [] });
    api.recebidos.mockRejectedValueOnce(new Error('rede'));
    const tela = await montar(api);
    await tela.tocar('Planos do personal');
    await tela.tocar('Tentar novamente');
    expect(tela.rotulos()).toContain('Usar este plano · Ciclo de verão');
  });
});
