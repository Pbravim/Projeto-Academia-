import type { PrescricaoRecebida } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { FonteDaSituacaoDoPersonal } from '../../application/prescricoes/SituacaoDoPersonal';
import { PrescricoesRecebidas } from '../prescricoes/PrescricoesRecebidas';
import { AreaSeguraContext } from '../shared/areaSegura';
import { ptBR } from '../shared/i18n/translations/pt-BR';

import { PersonalCard } from './PersonalCard';
import { useSituacaoDoPersonal } from './useSituacaoDoPersonal';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), FlatList: host('FlatList'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Modal: host('Modal'), Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (chave: string, valores: Record<string, string> = {}) => {
    const texto = chave.split('.').reduce<unknown>((no, parte) => (no as Record<string, unknown>)[parte], ptBR) as string;
    return Object.entries(valores).reduce((t, [nome, valor]) => t.replace(`%{${nome}}`, valor), texto);
  },
}));

const ficha: PrescricaoRecebida = {
  id: 'ficha-1', vinculoId: 'v1', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'aluno', nome: 'Rafa' }, nome: 'Treino A',
  versao: 2, publicadaEm: '2026-12-01T10:00:00.000Z', exercicios: [],
};
const apiDasFichas = (avisos: PrescricaoRecebida[] = []) => ({
  recebidas: vi.fn(async () => [ficha]), consultar: vi.fn(async () => ficha), historico: vi.fn(async () => []),
  iniciar: vi.fn(), concluir: vi.fn(), avisos: vi.fn(async () => avisos),
});
const chat = () => ({
  consultar: vi.fn(async () => ({ mensagens: [], podeEnviar: true })), enviar: vi.fn(), historicos: vi.fn(), remover: vi.fn(),
  habilitarNotificacoes: vi.fn(async () => true),
});

async function montar(elemento: ReactNode) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<AreaSeguraContext.Provider value={{ top: 40, bottom: 24 }}>{elemento}</AreaSeguraContext.Provider>);
  });
  const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
  const textos = (no: ReactTestInstance = r.root) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
  return {
    nos, textos: () => textos(),
    tocar: async (rotulo: string) => {
      const botao = nos('Pressable').find((n) => textos(n).includes(rotulo));
      if (!botao) throw new Error(`Sem botão "${rotulo}"`);
      await act(async () => { await botao.props.onPress(); });
    },
  };
}
const estilo = (no: ReactTestInstance) => Object.assign({}, ...[no.props.style].flat(Infinity).filter(Boolean)) as Record<string, unknown>;

describe('PersonalCard', () => {
  it('sem vínculo ativo não aparece', async () => {
    const tela = await montar(<PersonalCard personais={[]} chat={chat() as never} fichas={apiDasFichas() as never} />);
    expect(tela.nos('View')).toHaveLength(0);
  });

  it('diz quem é o personal e abre a conversa dele, com volta que não fala em vínculos', async () => {
    const api = chat();
    const tela = await montar(<PersonalCard personais={[{ vinculoId: 'v1', nome: 'Marina' }]} chat={api as never} fichas={apiDasFichas() as never} />);
    expect(tela.textos()).toContain('Seu personal · Marina');
    expect(tela.textos()).not.toContain('Há novidade nas suas fichas.');
    await tela.tocar('Abrir conversa · Marina');
    expect(api.consultar).toHaveBeenCalledWith('aluno', 'v1', undefined);
    expect(tela.textos()).not.toContain('Voltar aos vínculos');
    await tela.tocar('Voltar');
    expect(tela.nos('Modal')).toHaveLength(0);
  });

  it('avisa de ficha alterada, abre a lista e mostra a sessão iniciada por ela', async () => {
    const abrir = vi.fn();
    const iniciar = vi.fn(async () => undefined);
    const tela = await montar(<PersonalCard personais={[{ vinculoId: 'v1', nome: null }]} chat={chat() as never} fichas={apiDasFichas([ficha]) as never}
      sessaoNormal={{ iniciar, ativaId: async () => null, abrir }} />);
    expect(tela.textos()).toEqual(expect.arrayContaining(['Seu personal', 'Há novidade nas suas fichas.']));
    await tela.tocar('Fichas recebidas');
    expect(tela.textos()).toContain('Ficha atualizada');
    await tela.tocar('Treino A · Marina');
    await tela.tocar('Iniciar sessão');
    expect(iniciar).toHaveBeenCalledWith('ficha-1');
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(tela.nos('Modal')).toHaveLength(0);
  });
});

describe('entradas do personal na aba Treinos', () => {
  const conta = { accountId: 'aluno', email: 'a@example.test', subscribe: () => () => {} };

  it('somem para quem nunca teve personal', async () => {
    const tela = await montar(<PrescricoesRecebidas api={apiDasFichas() as never} conta={conta} visivel={false} propostas={{} as never} planos={{} as never} />);
    expect(tela.textos()).toEqual([]);
  });

  it('uma ficha com aviso basta para aparecerem', async () => {
    const tela = await montar(<PrescricoesRecebidas api={apiDasFichas([ficha]) as never} conta={conta} visivel={false} />);
    expect(tela.textos()).toEqual(expect.arrayContaining(['Do seu personal', 'Fichas recebidas', 'Ficha atualizada · Treino A']));
  });

  it('explicam o que há em cada uma, e a explicação também abre', async () => {
    const recebidas = vi.fn(async () => []);
    const tela = await montar(<PrescricoesRecebidas api={apiDasFichas() as never} conta={conta} propostas={{ recebidas, aplicar: vi.fn() }} />);
    const dica = 'O que seu personal sugere treinar em cada dia da semana. Você escolhe quais dias usar.';
    await act(async () => { tela.nos('Text').find((n) => n.props.children === dica)!.props.onPress(); });
    expect(recebidas).toHaveBeenCalledTimes(1);
    expect(tela.textos()).toContain('Seu personal ainda não sugeriu uma semana para você.');
  });

  it('o voltar do Android sai da ficha para a lista, e só depois fecha', async () => {
    const tela = await montar(<PrescricoesRecebidas api={apiDasFichas() as never} conta={conta} />);
    const voltar = () => act(async () => { tela.nos('Modal')[0].props.onRequestClose(); });
    await tela.tocar('Fichas recebidas');
    await tela.tocar('Treino A · Marina');
    await voltar();
    expect(tela.textos()).toContain('Treino A · Marina');
    await voltar();
    expect(tela.nos('Modal')).toHaveLength(0);
  });

  it('a tela aberta respeita a barra de status e a de gestos', async () => {
    const tela = await montar(<PrescricoesRecebidas api={apiDasFichas() as never} conta={conta} />);
    await tela.tocar('Fichas recebidas');
    const modal = tela.nos('Modal')[0];
    const cabecalho = modal.findAll((n) => (n.type as unknown) === 'View' && estilo(n).paddingTop !== undefined)[0];
    expect(estilo(cabecalho).paddingTop).toBeGreaterThanOrEqual(40);
    const rolagem = modal.find((n) => (n.type as unknown) === 'ScrollView');
    const conteudo = Object.assign({}, ...rolagem.props.contentContainerStyle) as { paddingBottom: number };
    expect(conteudo.paddingBottom).toBeGreaterThanOrEqual(24);
  });
});

describe('useSituacaoDoPersonal', () => {
  it('confere ao entrar na Sessão ou nos Treinos, e sem esperar quando vem do Perfil', async () => {
    const situacao = { ativos: [], temOuTeve: true };
    const atualizar = vi.fn(async () => {});
    const fonte: FonteDaSituacaoDoPersonal = { atual: () => situacao, acompanhar: () => () => {}, atualizar };
    const Tela = ({ modulo }: { modulo: string }) => <>{String(useSituacaoDoPersonal(fonte, modulo).temOuTeve)}</>;
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<Tela modulo="sessao" />); });
    for (const modulo of ['sessao', 'perfil', 'treinos', 'evolucao']) {
      await act(async () => { r.update(<Tela modulo={modulo} />); });
    }
    expect(r.toJSON()).toBe('true');
    expect(atualizar.mock.calls).toEqual([[false], [true]]);
  });
});
