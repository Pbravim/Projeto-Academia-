import type { EnviarMensagemAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { createElement, type ReactNode, type Ref, useImperativeHandle } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversaAcompanhamento } from './ConversaAcompanhamento';
import { ESPERA_DO_REENVIO_MS, INTERVALO_DE_ATUALIZACAO_MS, PRAZO_DA_REDE_MS } from './useConversaAcompanhamento';

const mocks = vi.hoisted(() => ({
  host: (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children),
  rolar: vi.fn(), compartilhar: vi.fn(async () => ({})), ouvintes: new Set<(estado: string) => void>(),
}));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_tipo: string, ouvir: (estado: string) => void) => {
    mocks.ouvintes.add(ouvir);
    return { remove: () => { mocks.ouvintes.delete(ouvir); } };
  } },
  Platform: { OS: 'android' }, Share: { share: mocks.compartilhar }, Image: mocks.host('Image'),
  View: mocks.host('View'), Text: mocks.host('Text'), TextInput: mocks.host('TextInput'), Pressable: mocks.host('Pressable'),
  KeyboardAvoidingView: mocks.host('KeyboardAvoidingView'), Modal: mocks.host('Modal'), ScrollView: mocks.host('ScrollView'),
  FlatList: ({ data, renderItem, ref, ListFooterComponent, ...props }: {
    data: { id: string }[]; renderItem: (linha: { item: unknown }) => ReactNode; ref?: Ref<unknown>; ListFooterComponent?: ReactNode;
  }) => {
    useImperativeHandle(ref, () => ({ scrollToOffset: mocks.rolar }));
    return createElement('FlatList', props, data.map((item) => createElement('Row', { key: item.id }, renderItem({ item }))), ListFooterComponent);
  },
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: mocks.host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, cor) => String(cor) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const agora = Date.parse('2026-12-02T14:00:00Z');
const minha: MensagemAcompanhamento = { id: 'minha', texto: 'Treinei hoje', autor: 'aluno', enviadaEm: '2026-12-02T13:55:00Z' };
const gravada: MensagemAcompanhamento = { ...minha, id: 'gravada', texto: 'Primeira', enviadaEm: '2026-12-02T14:00:01Z' };
const pagina = (mensagens: MensagemAcompanhamento[], campos: Partial<PaginaConversaAcompanhamento> = {}): PaginaConversaAcompanhamento =>
  ({ estado: 'ativo', podeEnviar: true, mensagens, anterior: null, ...campos });
const nuncaResponde = () => new Promise<never>(() => {});
const ERRO_ENVIO = 'Não foi possível confirmar o envio.';

let tela: ReactTestRenderer;
const textos = () => tela.root.findAllByType('Text').map(({ props }) => props.children);
const vezes = (texto: string) => textos().filter((item) => item === texto).length;
const botao = (rotulo: string) => tela.root.findAllByType('Pressable').find((node) =>
  node.props.accessibilityLabel === rotulo || node.findAllByType('Text').some(({ props }) => props.children === rotulo));
const tocar = (rotulo: string) => act(async () => { botao(rotulo)!.props.onPress(); });
const campo = () => tela.root.findByType('TextInput').props;
const escrever = (texto: string) => act(async () => { campo().onChangeText(texto); });
const esperar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const mudarEstado = (estado: string) => act(async () => { for (const ouvir of [...mocks.ouvintes]) ouvir(estado); });
const rolarAte = (y: number) => act(async () => { tela.root.findByType('FlatList').props.onScroll({ nativeEvent: { contentOffset: { y } } }); });
const bolha = () => tela.root.findAllByType('Pressable').find(({ props }) => props.onLongPress)!.props;
const acaoDeAcessibilidade = (actionName: string) => act(async () => { bolha().onAccessibilityAction({ nativeEvent: { actionName } }); });

function criarApi() {
  return {
    consultar: vi.fn(async (_papel: PapelNoVinculo, _id: string, _anterior?: string) => pagina([minha])),
    enviar: vi.fn(async (_papel: PapelNoVinculo, _id: string, _dados: EnviarMensagemAcompanhamento) => gravada),
    historicos: vi.fn(), habilitarNotificacoes: vi.fn(async () => true),
    remover: vi.fn(async () => ({ ...minha, texto: '', removidaEm: '2026-12-02T14:01:00Z' })),
  };
}
async function abrir(preparar: (api: ReturnType<typeof criarApi>) => object | void = () => {}) {
  const api = criarApi();
  const extras = preparar(api);
  await act(async () => {
    tela = TestRenderer.create(<ConversaAcompanhamento api={{ ...api, ...extras } as never} id="v1" papel="aluno" nome="Marina" historico={false} />);
  });
  await tocar('Abrir conversa · Marina');
  return api;
}
async function enviar(texto: string) {
  await escrever(texto);
  await tocar('Enviar mensagem');
}

beforeEach(() => { vi.useFakeTimers({ now: agora }); mocks.rolar.mockClear(); mocks.compartilhar.mockClear(); });
afterEach(async () => { await act(async () => tela.unmount()); vi.useRealTimers(); });

describe('envio sem confirmação', () => {
  it('reenvia sozinho uma vez, com a mesma tentativa, e mostra a mensagem uma vez só', async () => {
    const api = await abrir((a) => { a.enviar.mockRejectedValueOnce(new Error('resposta perdida')); });
    await enviar('Primeira');
    expect(textos()).toContain(ERRO_ENVIO);
    await esperar(ESPERA_DO_REENVIO_MS);
    expect(api.enviar).toHaveBeenCalledTimes(2);
    expect(api.enviar.mock.calls[1]).toEqual(api.enviar.mock.calls[0]);
    expect(textos()).not.toContain(ERRO_ENVIO);
    expect(vezes('Primeira')).toBe(1);
  });

  it('não insiste depois do reenvio automático, e a escolha volta para a pessoa', async () => {
    const api = await abrir((a) => { a.enviar.mockRejectedValue(new Error('sem rede')); });
    await enviar('Primeira');
    await esperar(ESPERA_DO_REENVIO_MS * 10);
    expect(api.enviar).toHaveBeenCalledTimes(2);
    expect(botao('Tentar enviar novamente')).toBeDefined();
  });

  it('não reenvia o que a pessoa descartou', async () => {
    const api = await abrir((a) => { a.enviar.mockRejectedValue(new Error('sem rede')); });
    await enviar('Primeira');
    await tocar('Descartar tentativa');
    await esperar(ESPERA_DO_REENVIO_MS * 2);
    expect(api.enviar).toHaveBeenCalledTimes(1);
    expect(vezes('Primeira')).toBe(0);
  });

  it('encerra a pendente quando a busca traz a mensagem gravada, e guarda o texto seguinte', async () => {
    const api = await abrir((a) => { a.enviar.mockRejectedValue(new Error('resposta perdida')); });
    await enviar('Primeira');
    await escrever('Segunda');
    api.consultar.mockResolvedValue(pagina([minha, gravada]));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(vezes('Primeira')).toBe(1);
    expect(textos()).not.toContain(ERRO_ENVIO);
    expect(campo().value).toBe('Segunda');
  });

  it('não confunde com uma mensagem igual que já estava na conversa', async () => {
    await abrir((a) => { a.enviar.mockRejectedValue(new Error('sem rede')); });
    await enviar('Treinei hoje');
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(textos()).toContain(ERRO_ENVIO);
    expect(vezes('Treinei hoje')).toBe(2);
  });

  it('encerra o arquivo pendente quando a busca traz o anexo gravado', async () => {
    const descartar = vi.fn();
    const arquivo = { uri: 'file:///cache/f.png', tipo: 'image/png', tamanho: 1000 };
    const api = await abrir(() => ({
      enviarAnexo: vi.fn(async () => { throw new Error('resposta perdida'); }),
      anexosLocais: { escolher: vi.fn(async () => arquivo), descartar, abrirTemporario: vi.fn(), compartilharPdf: vi.fn() },
    }));
    await tocar('Anexar foto');
    expect(botao('Tentar enviar o arquivo novamente')).toBeDefined();
    api.consultar.mockResolvedValue(pagina([minha, { ...gravada, texto: 'Foto', anexo: { tipo: 'image/png', tamanho: 1000 } }]));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(botao('Tentar enviar o arquivo novamente')).toBeUndefined();
    expect(descartar).toHaveBeenCalledExactlyOnceWith(arquivo);
  });
});

describe('rede que não responde', () => {
  it('dá por perdida a busca presa e volta a buscar', async () => {
    const api = await abrir();
    api.consultar.mockImplementationOnce(nuncaResponde);
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(api.consultar).toHaveBeenCalledTimes(2);
    await esperar(PRAZO_DA_REDE_MS + INTERVALO_DE_ATUALIZACAO_MS);
    expect(api.consultar.mock.calls.length).toBeGreaterThan(2);
  });

  it('solta o envio preso em "Enviando mensagem…"', async () => {
    await abrir((a) => { a.enviar.mockImplementation(nuncaResponde); });
    await enviar('Primeira');
    await esperar(PRAZO_DA_REDE_MS);
    expect(textos()).not.toContain('Enviando mensagem…');
    expect(textos()).toContain(ERRO_ENVIO);
  });
});

describe('quem está lendo mensagens antigas', () => {
  it('desce até a própria mensagem assim que ela sai', async () => {
    await abrir((a) => { a.enviar.mockImplementation(nuncaResponde); });
    await rolarAte(900);
    await enviar('Primeira');
    expect(mocks.rolar).toHaveBeenCalledWith({ offset: 0, animated: true });
  });

  it('explica por que "Enviar" espera enquanto a anterior não se resolve', async () => {
    await abrir((a) => { a.enviar.mockImplementation(nuncaResponde); });
    await enviar('Primeira');
    await escrever('Segunda');
    expect(botao('Enviar mensagem')!.props.disabled).toBe(true);
    expect(textos()).toContain('Aguarde: a mensagem anterior ainda está sendo enviada.');
    await esperar(PRAZO_DA_REDE_MS);
    expect(textos()).toContain('A mensagem anterior não foi confirmada. Reenvie ou descarte para enviar esta.');
  });
});

describe('segundo plano', () => {
  const cobertura = () => tela.root.findAllByType('View').filter(({ props }) =>
    props.style?.position === 'absolute' && props.style?.backgroundColor === 'background');

  it('cobre a conversa e, na volta, atualiza sem perder o lugar nem as páginas antigas', async () => {
    const velha = { ...minha, id: 'velha', texto: 'Mensagem de ontem', enviadaEm: '2026-12-01T10:00:00Z' };
    const api = await abrir((a) => {
      a.consultar.mockImplementation(async (_papel, _id, anterior) => anterior ? pagina([velha]) : pagina([minha], { anterior: 'cursor' }));
    });
    await tocar('Carregar mensagens anteriores');
    const lista = tela.root.findByType('FlatList');
    await mudarEstado('background');
    expect(cobertura()).toHaveLength(1);
    await mudarEstado('active');
    expect(cobertura()).toHaveLength(0);
    expect(tela.root.findByType('FlatList')).toBe(lista);
    expect(textos()).toEqual(expect.arrayContaining(['Mensagem de ontem', 'Treinei hoje']));
    expect(api.consultar).toHaveBeenCalledTimes(3);
  });

  it('cobre também a composição e o painel de ações, sem fechar nenhum dos dois', async () => {
    await abrir();
    await escrever('Rascunho reservado');
    await act(async () => { bolha().onLongPress(); });
    await mudarEstado('background');
    const [janela, painel] = tela.root.findAllByType('Modal');
    for (const moldura of [janela, painel]) {
      const ultima = moldura.findAllByType('View')[0].children.at(-1) as ReactTestInstance;
      expect(ultima.props.style).toMatchObject({ position: 'absolute', top: 0, bottom: 0, backgroundColor: 'background' });
    }
    await mudarEstado('active');
    expect(cobertura()).toHaveLength(0);
    expect(textos()).toContain('Ações da mensagem');
    expect(campo().value).toBe('Rascunho reservado');
  });

  it('avisa na volta sem rede que a conversa pode estar desatualizada, até a próxima busca', async () => {
    const aviso = 'Não foi possível atualizar a conversa. As mensagens já carregadas continuam aqui.';
    const api = await abrir();
    await mudarEstado('background');
    api.consultar.mockRejectedValueOnce(new Error('sem rede'));
    await mudarEstado('active');
    expect(textos()).toEqual(expect.arrayContaining([aviso, 'Treinei hoje']));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(textos()).not.toContain(aviso);
  });

  it('recarrega na volta quando a conversa ainda não tinha aberto', async () => {
    const api = await abrir((a) => { a.consultar.mockRejectedValueOnce(new Error('sem rede')); });
    await mudarEstado('background');
    await mudarEstado('active');
    expect(api.consultar).toHaveBeenCalledTimes(2);
    expect(textos()).toContain('Treinei hoje');
  });
});

describe('aviso de notificações desativadas', () => {
  it('aparece só dentro da conversa, e não empurra a tela de onde ela abriu', async () => {
    const aviso = 'Notificações não ativadas neste dispositivo.';
    await abrir((a) => { a.habilitarNotificacoes.mockResolvedValue(false); });
    const noModal = tela.root.findByType('Modal').findAllByType('Text').map(({ props }) => props.children);
    expect(noModal.filter((item) => item === aviso)).toHaveLength(1);
    await tocar('Voltar aos vínculos');
    expect(textos()).not.toContain(aviso);
  });
});

describe('texto do campo', () => {
  it('sobrevive à passagem para somente leitura', async () => {
    const api = await abrir();
    await escrever('Ainda escrevendo');
    api.consultar.mockResolvedValue(pagina([minha], { podeEnviar: false }));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(tela.root.findAllByType('TextInput')).toHaveLength(0);
    api.consultar.mockResolvedValue(pagina([minha]));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(campo().value).toBe('Ainda escrevendo');
  });

  it('recebe de volta a mensagem que falhou, junto do que veio depois', async () => {
    const api = await abrir((a) => { a.enviar.mockRejectedValue(new Error('sem rede')); });
    await enviar('Primeira');
    await escrever('Segunda');
    api.consultar.mockResolvedValue(pagina([minha], { podeEnviar: false }));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    api.consultar.mockResolvedValue(pagina([minha]));
    await esperar(INTERVALO_DE_ATUALIZACAO_MS);
    expect(campo().value).toBe('Primeira\nSegunda');
  });
});

describe('remoção e ações', () => {
  it('libera "Carregar mensagens anteriores" ao remover durante a paginação', async () => {
    await abrir((a) => {
      a.consultar.mockImplementation((_papel, _id, anterior) => anterior ? nuncaResponde() : Promise.resolve(pagina([minha], { anterior: 'cursor' })));
    });
    await tocar('Carregar mensagens anteriores');
    await acaoDeAcessibilidade('remover');
    await tocar('Remover mensagem');
    expect(botao('Carregar mensagens anteriores')?.props.disabled).toBe(false);
  });

  it('copia direto pela ação de acessibilidade, sem abrir o painel', async () => {
    await abrir();
    await acaoDeAcessibilidade('copiar');
    expect(mocks.compartilhar).toHaveBeenCalledWith({ message: 'Treinei hoje' });
    expect(textos()).not.toContain('Ações da mensagem');
  });

  it('avisa quando o prazo vence com a confirmação aberta', async () => {
    const api = await abrir();
    await acaoDeAcessibilidade('remover');
    await esperar(11 * 60_000);
    await tocar('Remover mensagem');
    expect(api.remover).not.toHaveBeenCalled();
    expect(textos()).toContain('O prazo para remover esta mensagem terminou.');
  });
});
