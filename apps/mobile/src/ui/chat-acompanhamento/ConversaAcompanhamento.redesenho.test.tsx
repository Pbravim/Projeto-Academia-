import type { MensagemAcompanhamento, PaginaConversaAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode, type Ref, useImperativeHandle } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversaIndisponivelError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';

import { ConversaAcompanhamento } from './ConversaAcompanhamento';
import { INTERVALO_DE_ATUALIZACAO_MS } from './useConversaAcompanhamento';

const mocks = vi.hoisted(() => ({
  host: (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children),
  rolar: vi.fn(), compartilhar: vi.fn(async () => ({})), mudarEstado: (_estado: string) => {},
}));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_tipo: string, ouvir: (estado: string) => void) => { mocks.mudarEstado = ouvir; return { remove: vi.fn() }; } },
  Platform: { OS: 'android' }, Share: { share: mocks.compartilhar }, Image: mocks.host('Image'),
  View: mocks.host('View'), Text: mocks.host('Text'), TextInput: mocks.host('TextInput'), Pressable: mocks.host('Pressable'),
  KeyboardAvoidingView: mocks.host('KeyboardAvoidingView'), Modal: mocks.host('Modal'), ScrollView: mocks.host('ScrollView'),
  FlatList: ({ data, renderItem, ref, ...props }: {
    data: { id: string }[]; renderItem: (linha: { item: unknown }) => ReactNode; ref?: Ref<unknown>;
  }) => {
    useImperativeHandle(ref, () => ({ scrollToOffset: mocks.rolar }));
    return createElement('FlatList', props, data.map((item) => createElement('Row', { key: item.id }, renderItem({ item }))));
  },
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: mocks.host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const agora = Date.parse('2026-12-02T14:00:00Z');
const minha: MensagemAcompanhamento = { id: 'minha', texto: 'Treinei hoje', autor: 'aluno', enviadaEm: '2026-12-02T13:55:00Z' };
const dele: MensagemAcompanhamento = { id: 'dele', texto: 'Muito bom', autor: 'personal', enviadaEm: '2026-12-02T14:00:10Z' };
const pagina = (mensagens: MensagemAcompanhamento[]): PaginaConversaAcompanhamento => ({ estado: 'ativo', podeEnviar: true, mensagens, anterior: null });

let tela: ReactTestRenderer;
const textos = () => tela.root.findAllByType('Text').map(({ props }) => props.children);
const botao = (rotulo: string) => tela.root.findAllByType('Pressable').find((node: ReactTestInstance) =>
  node.props.accessibilityLabel === rotulo || node.findAllByType('Text').some(({ props }) => props.children === rotulo));
const tocar = (rotulo: string) => act(async () => { botao(rotulo)!.props.onPress(); });
const escrever = (texto: string) => act(async () => { tela.root.findByType('TextInput').props.onChangeText(texto); });
const esperar = (ms = INTERVALO_DE_ATUALIZACAO_MS) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function criarApi() {
  return {
    consultar: vi.fn(async () => pagina([minha])), enviar: vi.fn(), historicos: vi.fn(),
    remover: vi.fn(async () => ({ ...minha, texto: '', removidaEm: '2026-12-02T14:01:00Z' })), habilitarNotificacoes: vi.fn(async () => true),
  };
}
async function abrir(api = criarApi()) {
  await act(async () => {
    tela = TestRenderer.create(<ConversaAcompanhamento api={api as never} id="v1" papel="aluno" nome="Marina" historico={false} />);
  });
  await tocar('Abrir conversa · Marina');
  return api;
}

beforeEach(() => { vi.useFakeTimers({ now: agora }); mocks.rolar.mockClear(); mocks.compartilhar.mockClear(); });
afterEach(async () => { await act(async () => tela.unmount()); vi.useRealTimers(); });

describe('conversa redesenhada', () => {
  it('mostra o nome da outra pessoa, o dia e o horário no fim do grupo', async () => {
    await abrir();
    expect(textos()).toEqual(expect.arrayContaining(['Marina', 'Hoje', 'Treinei hoje', '13:55']));
  });

  it('busca mensagens novas em silêncio e não puxa quem está lendo as antigas', async () => {
    const api = await abrir();
    await act(async () => { tela.root.findByType('FlatList').props.onScroll({ nativeEvent: { contentOffset: { y: 500 } } }); });
    api.consultar.mockResolvedValue(pagina([minha, dele]));
    await esperar();
    expect(textos()).toContain('Muito bom');
    expect(textos()).not.toContain('Consultando conversa…');
    await tocar('Novas mensagens');
    expect(mocks.rolar).toHaveBeenCalledWith({ offset: 0, animated: true });
    expect(botao('Novas mensagens')).toBeUndefined();
  });

  it('ignora a falha silenciosa e, na atualização pedida, avisa sem tirar a conversa', async () => {
    const api = await abrir();
    api.consultar.mockRejectedValue(new Error('sem rede'));
    await esperar();
    expect(tela.root.findAll(({ props }) => props.accessibilityRole === 'alert')).toHaveLength(0);
    await tocar('Atualizar conversa');
    expect(textos()).toContain('Não foi possível atualizar a conversa. As mensagens já carregadas continuam aqui.');
    expect(textos()).toContain('Treinei hoje');
  });

  it('fecha a conversa quando a busca silenciosa perde o acesso', async () => {
    const api = await abrir();
    api.consultar.mockRejectedValue(new ConversaIndisponivelError());
    await esperar();
    expect(textos()).not.toContain('Treinei hoje');
  });

  it('para de buscar fora do primeiro plano e volta ao retornar', async () => {
    const api = await abrir();
    await act(async () => mocks.mudarEstado('background'));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS * 4);
    expect(api.consultar).toHaveBeenCalledTimes(1);
    await act(async () => mocks.mudarEstado('active'));
    await esperar();
    expect(api.consultar).toHaveBeenCalledTimes(3);
  });

  it('mostra a mensagem na hora, sem buscar durante o envio, e guarda o que se escreve em seguida', async () => {
    const api = await abrir();
    let concluir!: (mensagem: MensagemAcompanhamento) => void;
    api.enviar.mockReturnValue(new Promise((resolve) => { concluir = resolve; }));
    await escrever('Primeira');
    await tocar('Enviar mensagem');
    expect(textos()).toEqual(expect.arrayContaining(['Primeira', 'Enviando mensagem…']));
    await escrever('Segunda');
    await esperar();
    expect(api.consultar).toHaveBeenCalledTimes(1);
    await act(async () => concluir({ ...minha, id: 'nova', texto: 'Primeira', enviadaEm: '2026-12-02T14:00:05Z' }));
    expect(textos().filter((texto) => texto === 'Primeira')).toHaveLength(1);
    expect(textos()).not.toContain('Enviando mensagem…');
    expect(tela.root.findByType('TextInput').props.value).toBe('Segunda');
  });

  it('descarta o envio que falhou e mantém o texto seguinte', async () => {
    const api = await abrir();
    api.enviar.mockRejectedValue(new Error('sem rede'));
    await escrever('Primeira');
    await tocar('Enviar mensagem');
    await escrever('Segunda');
    const descartar = tela.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some(({ props }) => /^Descartar/.test(String(props.children))));
    await act(async () => { descartar!.props.onPress(); });
    expect(textos()).not.toContain('Primeira');
    expect(tela.root.findByType('TextInput').props.value).toBe('Segunda');
  });

  it('abre as ações no toque longo, compartilha o texto e confirma antes de remover', async () => {
    const api = await abrir();
    const bolha = () => tela.root.findAllByType('Pressable').find(({ props }) => props.onLongPress)!;
    expect(bolha().props.accessibilityActions.map(({ name }: { name: string }) => name)).toEqual(['copiar', 'remover']);
    await act(async () => { bolha().props.onLongPress(); });
    await tocar('Copiar ou enviar');
    expect(mocks.compartilhar).toHaveBeenCalledWith({ message: 'Treinei hoje' });
    await act(async () => { bolha().props.onAccessibilityAction({ nativeEvent: { actionName: 'remover' } }); });
    expect(textos()).toContain('Remover esta mensagem para todos?');
    expect(api.remover).not.toHaveBeenCalled();
    await tocar('Remover mensagem');
    expect(textos()).toContain('Mensagem removida');
  });

  it('tira a remoção quando os 15 minutos vencem com a tela aberta', async () => {
    await abrir();
    expect(botao('Remover para todos')).toBeDefined();
    await esperar(11 * 60_000);
    expect(botao('Remover para todos')).toBeUndefined();
  });
});
