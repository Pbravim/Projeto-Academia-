import type { EnviarMensagemAcompanhamento, MensagemAcompanhamento, PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { VinculosAcompanhamentoSection } from '../vinculos-acompanhamento/VinculosAcompanhamentoSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: { OS: 'android' },
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'),
  FlatList: ({ data, renderItem, ListEmptyComponent }: {
    data: MensagemAcompanhamento[];
    renderItem: (linha: { item: MensagemAcompanhamento }) => ReactNode;
    ListEmptyComponent: ReactNode;
  }) => data.length ? data.map((item) => createElement('Row', { key: item.id }, renderItem({ item }))) : ListEmptyComponent,
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const baseUrl = 'https://academia.example.test/api/v1';
const vinculo: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Ana', papel: 'aluno', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const fim = { estado: 'encerrado', encerradoEm: '2026-11-27T14:00:00Z', encerradoPor: 'aluno' } as const;
let renderer: ReactTestRenderer | undefined;

function resposta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function render(fetchFn: typeof fetch, registros: RegistroVinculoAcompanhamento[] = [vinculo]) {
  const api = { consultar: vi.fn(async (papel: PapelNoVinculo) => registros.filter((item) => item.papel === papel)), encerrar: vi.fn() };
  const chat = new ChatAcompanhamentoApi(baseUrl, async () => 'token-de-teste', fetchFn);
  await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} chat={chat} />); });
  await tocar('Consultar vínculos');
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === label
    || node.findAllByType('Text').some((text) => text.props.children === label),
  );
}

async function tocar(label: string) {
  expect(botao(label)).toBeDefined();
  await act(async () => { botao(label)!.props.onPress(); });
}

function texto() {
  return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children);
}

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

describe('Conversa de acompanhamento no Perfil', () => {
  it('consulta e anuncia o aviso genérico ao abrir ou atualizar a área de vínculos', async () => {
    const api = { consultar: vi.fn(async () => []), encerrar: vi.fn() };
    const avisos = vi.fn(async () => [{
      id: 'aviso-1', evento: 'vinculo-promovido' as const, eventoId: 'privado-1', criadoEm: vinculo.iniciadoEm,
    }]);
    await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} avisos={avisos} />); });
    await tocar('Consultar vínculos');
    expect(avisos).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Uma vaga foi liberada e seu vínculo de acompanhamento foi ativado.');
    expect(texto()).not.toContain('privado-1');
    await tocar('Atualizar vínculos');
    expect(avisos).toHaveBeenCalledTimes(2);
  });

  it('mantém a tentativa quando a resposta se perde e exibe uma mensagem após reenviar', async () => {
    let mensagem: MensagemAcompanhamento | undefined;
    let falhar!: (motivo: Error) => void;
    const pendente = new Promise<Response>((_, reject) => { falhar = reject; });
    const fetchFn = vi.fn<typeof fetch>(async (_url, opcoes) => {
      if (opcoes?.method === 'GET') {
        return resposta({ estado: 'ativo', podeEnviar: true, mensagens: mensagem ? [mensagem] : [], anterior: null });
      }
      const dados = JSON.parse(String(opcoes?.body)) as EnviarMensagemAcompanhamento;
      const repetida = Boolean(mensagem);
      mensagem ??= { id: 'persistida-1', texto: dados.texto, autor: 'aluno', enviadaEm: '2026-12-02T14:00:00Z' };
      return repetida ? resposta(mensagem) : pendente;
    });

    await render(fetchFn);
    await tocar('Abrir conversa · Ana');
    const caminho = `${baseUrl}/chat-acompanhamento/aluno/${vinculo.id}`;
    expect(fetchFn.mock.calls[0][0]).toBe(caminho);
    expect(botao('Enviar mensagem')?.props.disabled).toBe(true);
    await act(async () => renderer!.root.findByType('TextInput').props.onChangeText(' Olá, Ana '));
    await tocar('Enviar mensagem');
    expect(texto()).toContain('Enviando mensagem…');
    await act(async () => { falhar(new Error('Resposta perdida')); });
    expect(texto()).toContain('Não foi possível confirmar o envio.');
    await tocar('Voltar aos vínculos');
    await tocar('Abrir conversa · Ana');
    await tocar('Tentar enviar novamente');

    const primeiroEnvio = fetchFn.mock.calls[1];
    expect(fetchFn.mock.calls[3]).toEqual(primeiroEnvio);
    expect(primeiroEnvio[1]?.headers).toMatchObject({ Authorization: 'Bearer token-de-teste' });
    expect(JSON.parse(String(primeiroEnvio[1]?.body))).toEqual({ tentativaId: expect.any(String), texto: 'Olá, Ana' });
    expect(texto().filter((item) => item === 'Olá, Ana')).toHaveLength(1);
    expect(botao('Enviar mensagem')?.props.disabled).toBe(true);
  });

  it('atualiza o chat após um encerramento remoto e oferece ao aluno o histórico somente para leitura', async () => {
    const anterior: MensagemAcompanhamento = { id: '1', autor: 'personal', texto: 'Mensagem já recebida', enviadaEm: vinculo.iniciadoEm };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta({ estado: 'ativo', podeEnviar: true, mensagens: [anterior], anterior: null }))
      .mockResolvedValueOnce(resposta({ code: 'VINCULO_ENCERRADO' }, 409))
      .mockResolvedValueOnce(resposta({ estado: 'encerrado', podeEnviar: false, mensagens: [anterior], anterior: null }));
    await render(fetchFn, [vinculo, { ...vinculo, ...fim, id: 'vinculo-2', nome: 'Beto', papel: 'personal' }]);
    expect(botao('Ler histórico · Beto')).toBeUndefined();
    expect(botao('Abrir conversa · Beto')).toBeUndefined();
    await tocar('Abrir conversa · Ana');
    await act(async () => renderer!.root.findByType('TextInput').props.onChangeText('Olá'));
    await tocar('Enviar mensagem');
    expect(texto()).toContain('Mensagem já recebida');
    expect(texto()).toContain('Histórico disponível somente para leitura.');
    expect(botao('Enviar mensagem')).toBeUndefined();
  });

  it('retira a conversa do personal assim que a consulta seguinte é recusada', async () => {
    const mensagem: MensagemAcompanhamento = { id: '1', autor: 'aluno', texto: 'Mensagem privada', enviadaEm: vinculo.iniciadoEm };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta({ estado: 'ativo', podeEnviar: true, mensagens: [mensagem], anterior: null }))
      .mockResolvedValueOnce(resposta({}, 404));
    await render(fetchFn, [{ ...vinculo, papel: 'personal' }]);
    await tocar('Abrir conversa · Ana');
    expect(fetchFn.mock.calls[0][0]).toBe(`${baseUrl}/chat-acompanhamento/personal/${vinculo.id}`);
    expect(texto()).toContain('Mensagem privada');
    await tocar('Atualizar conversa');
    expect(texto()).toContain('Esta conversa está indisponível para sua conta.');
    expect(texto()).not.toContain('Mensagem privada');
    expect(botao('Enviar mensagem')).toBeUndefined();
  });

  it('confirma a remoção própria e substitui o texto preservando a mensagem', async () => {
    const enviadaEm = new Date(Date.now() - 60_000).toISOString();
    const mensagem: MensagemAcompanhamento = { id: 'mensagem-propria', autor: 'aluno', texto: 'Texto privado inventado', enviadaEm };
    const removida: MensagemAcompanhamento = { ...mensagem, texto: 'Mensagem removida', removidaEm: new Date().toISOString() };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta({ estado: 'ativo', podeEnviar: true, mensagens: [mensagem], anterior: null }))
      .mockResolvedValueOnce(resposta(removida));
    await render(fetchFn);
    await tocar('Abrir conversa · Ana');
    await tocar('Remover para todos');
    expect(texto()).toContain('Remover esta mensagem para todos?');
    await tocar('Remover mensagem');
    expect(fetchFn.mock.calls[1][0]).toBe(`${baseUrl}/chat-acompanhamento/aluno/${vinculo.id}/mensagens/${mensagem.id}`);
    expect(fetchFn.mock.calls[1][1]?.method).toBe('DELETE');
    expect(texto()).toContain('Mensagem removida');
    expect(texto()).not.toContain('Texto privado inventado');
  });

  it('preserva a mensagem e informa quando o servidor recusa por prazo vencido', async () => {
    const enviadaEm = new Date(Date.now() - 60_000).toISOString();
    const mensagem: MensagemAcompanhamento = { id: 'mensagem-vencida', autor: 'aluno', texto: 'Texto privado inventado', enviadaEm };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta({ estado: 'ativo', podeEnviar: true, mensagens: [mensagem], anterior: null }))
      .mockResolvedValueOnce(resposta({ code: 'JANELA_REMOVER_EXPIRADA' }, 409));
    await render(fetchFn);
    await tocar('Abrir conversa · Ana');
    await tocar('Remover para todos');
    await tocar('Remover mensagem');

    expect(texto()).toContain('O prazo para remover esta mensagem terminou.');
    expect(texto()).toContain('Texto privado inventado');
  });

  it('oferece acesso ao histórico preservado quando o registro do vínculo já não existe', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([{ vinculoId: vinculo.id, nomePersonal: 'Ana', iniciadoEm: vinculo.iniciadoEm }]))
      .mockResolvedValueOnce(resposta({ estado: 'encerrado', podeEnviar: false, mensagens: [], anterior: null }));
    await render(fetchFn, []);
    await tocar('Históricos preservados');
    expect(fetchFn.mock.calls[0][0]).toBe(`${baseUrl}/chat-acompanhamento/historicos`);
    const botaoHistorico = renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text')
      .some((item) => String(item.props.children).startsWith('Ler histórico · Ana')));
    expect(botaoHistorico).toBeDefined();
    await act(async () => { botaoHistorico!.props.onPress(); });
    expect(fetchFn.mock.calls[1][0]).toBe(`${baseUrl}/chat-acompanhamento/aluno/${vinculo.id}`);
    expect(texto()).toContain('Histórico disponível somente para leitura.');
  });
});
