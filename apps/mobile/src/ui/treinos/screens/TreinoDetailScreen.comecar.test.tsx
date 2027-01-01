import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PerguntaPendenteContext } from '../../sessao/perguntaPendente';

import { TreinoDetailScreen } from './TreinoDetailScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
const voltar = vi.hoisted(() => ({ cb: null as (() => void) | null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: (cb: () => void) => { voltar.cb = cb; } }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string, valores?: { nome?: string }) => (valores?.nome ? `${chave}|${valores.nome}` : chave), useLocale: () => 'pt-BR',
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../components/ExercicioCardTreino', () => ({ ExercicioCardTreino: host('Cartao') }));
vi.mock('../components/ExercisePickerGroup', () => ({ ExercisePickerGroup: () => null }));
vi.mock('../components/SubstitutosPickerModal', () => ({ SubstitutosPickerModal: () => null }));
vi.mock('../components/TreinoDetailHeader', () => ({ TreinoDetailHeader: host('Cabecalho') }));
vi.mock('../presenters/buildTreinoDetailViewModel', () => ({
  buildTreinoDetailViewModel: () => ({ emptyStateMessage: null, exercicios: [{ treinoExercicioId: 'te1', name: 'Supino' }] }),
}));

const te = {
  id: 'te1', exercicioId: 'ex1', ordem: 1, grupoId: null, metodo: 'normal', seriesRecomendadas: 3,
  execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: 60,
};
const tipo = (nome: string) => (n: ReactTestInstance) => (n.type as unknown) === nome;

async function montar({
  sessaoAtiva = null as { id: string; treinoNomeSnapshot: string } | null, comecar = vi.fn(async () => {}), semComecar = false,
  salvarFaixa = undefined as (() => Promise<boolean>) | undefined, perguntaPendente = false,
} = {}) {
  const ordem: string[] = [];
  const acoes = {
    onUpdateRecomendacoes: vi.fn(async () => { ordem.push('salvar'); return true; }),
    onUpdateFaixa: salvarFaixa,
    onBack: vi.fn(() => { ordem.push('fechar'); }),
    onGoToSessao: vi.fn(),
  };
  const props = {
    treino: { id: 't1', name: 'Peito', objetivo: null }, treinoExercicios: [te], availableExercises: [],
    exercisesById: new Map(), alternativasByExercicioId: new Map(), errorMessage: null, feedbackMessage: null,
    isExporting: false, getSessaoAtiva: async () => sessaoAtiva, ...acoes,
    onComecar: semComecar ? undefined : async () => { ordem.push('começar'); await comecar(); },
  } as unknown as Parameters<typeof TreinoDetailScreen>[0];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <PerguntaPendenteContext.Provider value={() => perguntaPendente}><TreinoDetailScreen {...props} /></PerguntaPendenteContext.Provider>,
    );
  });
  const botao = (rotulo: string) => r.root.findAll(tipo('Pressable')).find((n) => n.findAll(tipo('Text')).some((f) => f.props.children === rotulo));
  return {
    r, ordem, acoes, botao,
    textos: () => r.root.findAll(tipo('Text')).map((n) => n.props.children as unknown),
    tocar: async (rotulo: string) => { await act(async () => { await botao(rotulo)!.props.onPress(); }); },
    digitar: async () => { await act(async () => { r.root.find(tipo('Cartao')).props.onChangeRecs('4', '10', '', '60'); }); },
    dialogo: () => r.root.findAll(tipo('ConfirmDialog')).find((n) => n.props.title === 'treinos.detail.jaEmAndamento.title'),
  };
}

describe('TreinoDetailScreen: barra de ações', () => {
  it('"Salvar treino" e "Começar treino" ficam fora da rolagem, sempre à vista', async () => {
    const { r, botao } = await montar();
    const naRolagem = r.root.find(tipo('ScrollView')).findAll(tipo('Text')).map((n) => n.props.children);
    for (const rotulo of ['treinos.detail.salvarTreino', 'treinos.detail.comecarTreino']) {
      expect(botao(rotulo)).toBeDefined();
      expect(naRolagem).not.toContain(rotulo);
    }
  });

  it('começa direto quando nada mudou e fecha o treino', async () => {
    const { ordem, tocar } = await montar();
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual(['começar', 'fechar']);
  });

  it('com algo digitado, salva antes de começar', async () => {
    const { ordem, tocar, digitar } = await montar();
    await digitar();
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual(['salvar', 'começar', 'fechar']);
  });

  it('com outra sessão em andamento não começa: diz qual é e leva até ela', async () => {
    const { ordem, tocar, dialogo, acoes } = await montar({ sessaoAtiva: { id: 's1', treinoNomeSnapshot: 'Costas' } });
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual([]);
    expect(dialogo()!.props.message).toBe('treinos.detail.jaEmAndamento.message|Costas');
    await act(async () => { dialogo()!.props.onConfirm(); });
    expect(acoes.onGoToSessao).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeUndefined();
  });

  it('se não der para começar, avisa e mantém o treino aberto', async () => {
    const { r, tocar, acoes } = await montar({ comecar: vi.fn(async () => { throw new Error('falhou'); }) });
    await tocar('treinos.detail.comecarTreino');
    expect(r.root.findAll(tipo('Text')).map((n) => n.props.children)).toContain('sessao.errors.iniciar');
    expect(acoes.onBack).not.toHaveBeenCalled();
  });

  it('se o que foi digitado não salvar, não começa nem fecha, e diz que não salvou', async () => {
    const { ordem, tocar, digitar, acoes, textos } = await montar();
    acoes.onUpdateRecomendacoes.mockResolvedValueOnce(false);
    await digitar();
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual([]);
    expect(textos()).toContain('treinos.detail.naoSalvou');

    // Nova tentativa: salva, começa e o aviso some.
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual(['salvar', 'começar', 'fechar']);
    expect(textos()).not.toContain('treinos.detail.naoSalvou');
  });

  it('"Salvar treino" que falha mantém o treino aberto e diz que não salvou', async () => {
    const { ordem, tocar, digitar, acoes, textos } = await montar();
    acoes.onUpdateRecomendacoes.mockResolvedValueOnce(false);
    await digitar();
    await tocar('treinos.detail.salvarTreino');
    expect(ordem).toEqual([]);
    expect(textos()).toContain('treinos.detail.naoSalvou');
  });

  it('falha na faixa de repetições também conta como não salvo', async () => {
    const { ordem, tocar, r, textos } = await montar({ salvarFaixa: async () => false });
    await act(async () => { r.root.find(tipo('Cartao')).props.onChangeFaixa('12', '2'); });
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual(['salvar']);
    expect(textos()).toContain('treinos.detail.naoSalvou');
  });

  it('voltar com falha ao salvar pergunta, para ninguém ficar preso na tela', async () => {
    const { r, ordem, digitar, acoes } = await montar();
    acoes.onUpdateRecomendacoes.mockResolvedValueOnce(false);
    await digitar();
    await act(async () => { voltar.cb!(); });
    expect(ordem).toEqual([]);
    const aviso = r.root.findAll(tipo('ConfirmDialog')).find((n) => n.props.message === 'treinos.naoSalvo.sair')!;
    await act(async () => { aviso.props.onConfirm(); });
    expect(ordem).toEqual(['fechar']);
  });

  it('voltar sem ter mudado nada não fala em alterações perdidas, mesmo se a gravação falhar', async () => {
    const { r, ordem, acoes } = await montar();
    acoes.onUpdateRecomendacoes.mockResolvedValueOnce(false);
    await act(async () => { voltar.cb!(); });
    expect(ordem).toEqual(['fechar']);
    expect(r.root.findAll(tipo('ConfirmDialog')).some((n) => n.props.message === 'treinos.naoSalvo.sair')).toBe(false);
  });

  it('com a pergunta do treino anterior sem resposta, avisa antes: responder leva à Sessão sem começar', async () => {
    const { r, ordem, tocar, acoes } = await montar({ perguntaPendente: true });
    const aviso = () => r.root.findAll(tipo('ConfirmDialog')).find((n) => n.props.title === 'sessao.decisao.pendente.titulo');
    await tocar('treinos.detail.comecarTreino');
    expect(ordem).toEqual([]);
    expect(aviso()!.props).toMatchObject({ cancelLabel: 'sessao.decisao.pendente.responder', confirmLabel: 'sessao.decisao.pendente.comecar' });
    await act(async () => { aviso()!.props.onCancel(); });
    expect(acoes.onGoToSessao).toHaveBeenCalledTimes(1);
    expect(ordem).toEqual([]);

    await tocar('treinos.detail.comecarTreino');
    await act(async () => { aviso()!.props.onConfirm(); });
    expect(ordem).toEqual(['começar', 'fechar']);
    expect(aviso()).toBeUndefined();
  });

  it('dois toques seguidos em "Começar treino" iniciam uma sessão só', async () => {
    const { ordem, botao } = await montar();
    const { onPress } = botao('treinos.detail.comecarTreino')!.props as { onPress: () => Promise<void> };
    await act(async () => { await Promise.all([onPress(), onPress()]); });
    expect(ordem).toEqual(['começar', 'fechar']);
  });

  it('quem monta sem a ação de começar só tem o salvar', async () => {
    const { botao } = await montar({ semComecar: true });
    expect(botao('treinos.detail.comecarTreino')).toBeUndefined();
    expect(botao('treinos.detail.salvarTreino')).toBeDefined();
  });
});
