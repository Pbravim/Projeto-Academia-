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

describe('Anexos na conversa de acompanhamento', () => {
  it('mostra progresso, mantém a mesma tentativa após falha de rede e conclui sem duplicar', async () => {
    const { local } = portaFake();
    let progredir: ((fracao: number) => void) | undefined;
    let falhar: ((erro: Error) => void) | undefined;
    local.transmitir.mockImplementationOnce(({ aoProgredir }) => new Promise((_, rejeitar) => { progredir = aoProgredir; falhar = rejeitar; }));
    await abrir(local, consultaFetch(pagina()) as typeof fetch);

    await tocar('Anexar PDF');
    expect(local.escolher).toHaveBeenCalledWith('pdf', 'vinculo-1');
    await act(async () => { progredir!(0.42); });
    expect(textos()).toContain('Enviando arquivo · 42%');
    expect(textos()).toContain('Documento PDF · 1,3 MB');
    await act(async () => { falhar!(new Error('rede caiu')); });
    expect(textos()).toContain('Não foi possível confirmar o envio do arquivo.');
    expect(botao('Anexar foto')).toBeUndefined();

    local.transmitir.mockResolvedValueOnce({ status: 200, corpo: JSON.stringify(mensagemPdf) });
    await tocar('Tentar enviar o arquivo novamente');
    const [primeira, segunda] = local.transmitir.mock.calls.map(([pedido]) => pedido);
    expect(segunda.tentativaId).toBe(primeira.tentativaId);
    expect(segunda.arquivo).toBe(arquivo);
    expect(segunda.url).toBe(`${baseUrl}/chat-acompanhamento/aluno/vinculo-1/anexos`);
    expect(local.descartar).toHaveBeenCalledExactlyOnceWith(arquivo);
    expect(renderer!.root.findAllByType('Row')).toHaveLength(1);
    expect(botao('Abrir PDF')).toBeDefined();
    expect(botao('Anexar PDF')).toBeDefined();
  });

  it('ignora seleção cancelada e explica formato, tamanho e recusa do servidor', async () => {
    const { local } = portaFake();
    await abrir(local, consultaFetch(pagina()) as typeof fetch);
    local.escolher.mockResolvedValueOnce(null);
    await tocar('Anexar foto');
    expect(local.transmitir).not.toHaveBeenCalled();
    expect(renderer!.root.findAll((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0);

    local.escolher.mockRejectedValueOnce(new AnexoInvalidoError('tamanho'));
    await tocar('Anexar foto');
    expect(textos()).toContain('O arquivo precisa ter até 20 MB.');
    local.escolher.mockRejectedValueOnce(new AnexoInvalidoError('tipo'));
    await tocar('Anexar PDF');
    expect(textos()).toContain('Escolha uma foto JPEG ou PNG, ou um PDF.');
    local.escolher.mockRejectedValueOnce(new Error('sem permissão'));
    await tocar('Anexar PDF');
    expect(textos()).toContain('Não foi possível ler o arquivo escolhido.');

    local.transmitir.mockResolvedValueOnce({ status: 413, corpo: '{}' });
    await tocar('Anexar PDF');
    expect(textos()).toContain('O arquivo foi recusado. Escolha uma foto JPEG/PNG ou um PDF válido de até 20 MB.');
    expect(local.descartar).toHaveBeenCalledWith(arquivo);
    expect(botao('Tentar enviar o arquivo novamente')).toBeUndefined();
  });

  it('descarta o arquivo pendente quando a conversa sai de cena na troca de conta', async () => {
    const { local } = portaFake();
    local.transmitir.mockRejectedValueOnce(new Error('rede caiu'));
    await abrir(local, consultaFetch(pagina()) as typeof fetch);
    await tocar('Anexar PDF');
    await tocar('Voltar aos vínculos');
    expect(local.descartar).not.toHaveBeenCalled();
    await act(async () => renderer!.unmount());
    renderer = undefined;
    expect(local.descartar).toHaveBeenCalledExactlyOnceWith(arquivo);
  });

  it('descarta o arquivo pendente quando a autorização se perde', async () => {
    const { local } = portaFake();
    local.transmitir.mockResolvedValueOnce({ status: 404, corpo: '{}' });
    await abrir(local, consultaFetch(pagina()) as typeof fetch);
    await tocar('Anexar PDF');
    expect(textos()).toContain('Esta conversa está indisponível para sua conta.');
    expect(local.descartar).toHaveBeenCalledWith(arquivo);
  });

  it('abre a foto em prévia temporária, apaga ao fechar ou sair e fecha ao perder acesso', async () => {
    const { local, apagar } = portaFake();
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchFn = vi.fn(async (url: string) => url.endsWith('/anexo')
      ? new Response(bytes, { headers: { 'Content-Type': 'image/png' } })
      : new Response(JSON.stringify(pagina([mensagemFoto])), { status: 200 }));
    await abrir(local, fetchFn as unknown as typeof fetch);
    expect(textos()).toContain('Foto · 0,1 MB');

    await tocar('Abrir foto');
    expect(local.abrirTemporario).toHaveBeenCalledWith('vinculo-1', 'image/png', bytes);
    expect(renderer!.root.findByType('Image' as never).props.source).toEqual({ uri: 'file:///cache/chat-anexos/conta-a/vinculo-1/t.png' });
    await tocar('Fechar foto');
    expect(apagar).toHaveBeenCalledTimes(1);

    await tocar('Abrir foto');
    await act(async () => { for (const ouvinte of [...appState.ouvintes]) ouvinte('background'); });
    expect(apagar).toHaveBeenCalledTimes(2);
    expect(renderer!.root.findAllByType('Image' as never)).toHaveLength(0);
    await act(async () => { for (const ouvinte of [...appState.ouvintes]) ouvinte('active'); });

    await tocar('Abrir foto');
    await act(async () => renderer!.unmount());
    renderer = undefined;
    expect(apagar).toHaveBeenCalledTimes(3);
  });

  it('não grava nada quando o anexo foi revogado e recarrega como indisponível', async () => {
    const { local } = portaFake();
    const fetchFn = vi.fn(async (url: string) => url.endsWith('/anexo')
      ? new Response(null, { status: 404 })
      : new Response(JSON.stringify(pagina([mensagemFoto, mensagemPdf])), { status: 200 }));
    await abrir(local, fetchFn as unknown as typeof fetch);
    await tocar('Abrir PDF');
    expect(local.compartilharPdf).not.toHaveBeenCalled();
    expect(textos()).toContain('Esta conversa está indisponível para sua conta.');
    expect(local.abrirTemporario).not.toHaveBeenCalled();
  });

  it('entrega o PDF ao visualizador do sistema e permite tentar de novo após falha', async () => {
    const { local } = portaFake();
    const bytes = new Uint8Array([37, 80, 68, 70]);
    const fetchFn = vi.fn(async (url: string) => url.endsWith('/anexo')
      ? new Response(bytes, { headers: { 'Content-Type': 'application/pdf' } })
      : new Response(JSON.stringify(pagina([mensagemPdf], false)), { status: 200 }));
    local.compartilharPdf.mockRejectedValueOnce(new Error('sem app'));
    await abrir(local, fetchFn as unknown as typeof fetch);
    expect(botao('Anexar PDF')).toBeUndefined();
    await tocar('Abrir PDF');
    expect(textos()).toContain('Não foi possível abrir o anexo. Verifique a conexão e tente de novo.');
    await tocar('Tentar abrir novamente');
    expect(local.compartilharPdf).toHaveBeenLastCalledWith('vinculo-1', bytes);
    expect(textos()).not.toContain('Não foi possível abrir o anexo. Verifique a conexão e tente de novo.');
  });

  it('mantém mensagens de texto e removidas sem controles de anexo', async () => {
    const { local } = portaFake();
    await abrir(local, consultaFetch(pagina([
      { id: 't', autor: 'aluno', texto: 'Olá', enviadaEm, removidaEm: null },
      { id: 'r', autor: 'aluno', texto: 'Mensagem removida', enviadaEm, removidaEm: enviadaEm },
    ])) as typeof fetch);
    expect(textos()).toEqual(expect.arrayContaining(['Olá', 'Mensagem removida']));
    expect(botao('Abrir foto')).toBeUndefined();
    expect(botao('Abrir PDF')).toBeUndefined();
  });
});
