import type { MensagemAcompanhamento, PaginaConversaAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AnexoInvalidoError, type AnexosChatLocais, type ArquivoAnexoLocal } from '../../infrastructure/chat-acompanhamento/AnexosChat';
import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';

import { ConversaAcompanhamento } from './ConversaAcompanhamento';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const appState = vi.hoisted(() => ({ ouvintes: [] as ((estado: string) => void)[] }));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_: string, ouvinte: (estado: string) => void) => {
    appState.ouvintes.push(ouvinte);
    return { remove: () => { appState.ouvintes = appState.ouvintes.filter((item) => item !== ouvinte); } };
  } },
  Platform: { OS: 'android' },
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'), Image: host('Image'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'),
  FlatList: ({ data, renderItem, ListEmptyComponent }: {
    data: MensagemAcompanhamento[];
    renderItem: (linha: { item: MensagemAcompanhamento }) => ReactNode;
    ListEmptyComponent: ReactNode;
  }) => data.length ? data.map((item) => createElement('Row', { key: item.id }, renderItem({ item }))) : ListEmptyComponent,
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const baseUrl = 'https://academia.example.test/api/v1';
const enviadaEm = '2026-12-10T12:00:00Z';
const arquivo: ArquivoAnexoLocal = { uri: 'file:///cache/chat-anexos/conta-a/vinculo-1/a.pdf', tipo: 'application/pdf', tamanho: 1_250_000 };
const mensagemPdf: MensagemAcompanhamento = {
  id: 'm-pdf', autor: 'aluno', texto: 'Documento PDF', enviadaEm, removidaEm: null, anexo: { tipo: 'application/pdf', tamanho: 1_250_000 },
};
const mensagemFoto: MensagemAcompanhamento = {
  id: 'm-foto', autor: 'personal', texto: 'Foto', enviadaEm, removidaEm: null, anexo: { tipo: 'image/png', tamanho: 3 },
};
let renderer: ReactTestRenderer | undefined;

function pagina(mensagens: MensagemAcompanhamento[] = [], podeEnviar = true): PaginaConversaAcompanhamento {
  return { estado: 'ativo', podeEnviar, mensagens, anterior: null };
}

function portaFake() {
  const apagar = vi.fn();
  const local = {
    escolher: vi.fn<AnexosChatLocais['escolher']>(async () => arquivo),
    descartar: vi.fn<AnexosChatLocais['descartar']>(),
    transmitir: vi.fn<AnexosChatLocais['transmitir']>(),
    abrirTemporario: vi.fn<AnexosChatLocais['abrirTemporario']>(() => ({ uri: 'file:///cache/chat-anexos/conta-a/vinculo-1/t.png', apagar })),
    compartilharPdf: vi.fn<AnexosChatLocais['compartilharPdf']>(async () => undefined),
  };
  return { local, apagar };
}

async function abrir(local: AnexosChatLocais, fetchFn: typeof fetch) {
  const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token-de-teste', fetchFn, undefined, local);
  await act(async () => {
    renderer = TestRenderer.create(<ConversaAcompanhamento api={api} id="vinculo-1" papel="aluno" nome="Ana" historico={false} />);
  });
  await tocar('Abrir conversa · Ana');
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === label
    || node.findAllByType('Text').some((text) => text.props.children === label),
  );
}

async function tocar(label: string) {
  expect(botao(label), label).toBeDefined();
  await act(async () => { botao(label)!.props.onPress(); });
}

function textos() {
  return renderer!.root.findAllByType('Text').map((node) => [node.props.children].flat(3).join(''));
}

function consultaFetch(...paginas: PaginaConversaAcompanhamento[]) {
  const fila = [...paginas];
  return vi.fn(async () => new Response(JSON.stringify(fila.length > 1 ? fila.shift() : fila[0]), { status: 200 }));
}

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  appState.ouvintes = [];
});

describe('Anexos na conversa de acompanhamento: descarte', () => {
  it('descarta o arquivo que falhou quando o usuário desiste do envio', async () => {
    const { local } = portaFake();
    local.transmitir.mockRejectedValueOnce(new Error('rede caiu'));
    await abrir(local, consultaFetch(pagina()) as typeof fetch);
    await tocar('Anexar PDF');
    expect(local.descartar).not.toHaveBeenCalled();
    await tocar('Descartar arquivo');
    expect(local.descartar).toHaveBeenCalledExactlyOnceWith(arquivo);
    expect(botao('Tentar enviar o arquivo novamente')).toBeUndefined();
    expect(botao('Anexar PDF')).toBeDefined();
  });

  it('descarta o arquivo pendente e recarrega quando o vínculo foi encerrado durante o envio', async () => {
    const { local } = portaFake();
    local.transmitir.mockResolvedValueOnce({ status: 409, corpo: JSON.stringify({ code: 'VINCULO_ENCERRADO' }) });
    const fetchFn = consultaFetch(pagina(), pagina([], false));
    await abrir(local, fetchFn as typeof fetch);
    await tocar('Anexar PDF');
    expect(local.descartar).toHaveBeenCalledExactlyOnceWith(arquivo);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(botao('Tentar enviar o arquivo novamente')).toBeUndefined();
  });
});
