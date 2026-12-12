import type { EmailVerificationStatusDto, PedidoCadastroProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { CadastroProfissionalApi } from '../../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { ConviteAcompanhamentoApi } from '../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);

vi.mock('react-native', () => ({
  Text: host('Text'), View: host('View'), Pressable: host('Pressable'),
  TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (styles: unknown) => styles },
}));
const getDocumentAsync = vi.hoisted(() => vi.fn());
vi.mock('expo-document-picker', () => ({ getDocumentAsync }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string, vars?: { data?: string }) =>
    vars?.data && key === 'cadastroProfissional.validadeCip' ? `${key} ${vars.data}` : key,
}));
const useBackupSync = vi.hoisted(() => vi.fn());
vi.mock('../perfil/hooks/useBackupSync', () => ({ useBackupSync }));

const email = 'titular@example.test';
const dados = { nome: 'Maria Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP' };
const pendente: PedidoCadastroProfissional = {
  ...dados, id: 'pedido', estado: 'PENDENTE', solicitadoEm: '2026-11-25T13:00:00Z', revisadoEm: null,
};
const revisadoEm = '2026-11-25T15:00:00Z';

describe('cadastro profissional no Perfil', () => {
  const fetchFn = vi.fn<typeof fetch>();
  const session = { email: email as string | null, getAccessToken: vi.fn().mockResolvedValue('token-da-conta') };
  const apiUrl = 'https://academia.example.test/api/v1';
  const client = new CadastroProfissionalApi(apiUrl, session, fetchFn);
  const backup = {
    cadastroProfissional: client,
    convites: new ConviteAcompanhamentoApi(apiUrl, session.getAccessToken, fetchFn),
    emailVerification: {
      status: async (): Promise<EmailVerificationStatusDto> => ({
        email: session.email ?? email, state: 'unverified', retryAt: null,
      }),
      request: vi.fn(),
      confirm: vi.fn(),
    },
    session: {} as never,
    syncNow: vi.fn(),
    restore: vi.fn(),
  };
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    fetchFn.mockReset();
    getDocumentAsync.mockReset();
    setAccount(email);
  });

  afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
    vi.unstubAllGlobals();
  });

  function setAccount(account: string | null) {
    session.email = account;
    useBackupSync.mockReturnValue({ email: account, authenticated: account !== null, busy: false });
  }

  function button(label: string) {
    return renderer!.root.findAllByType('Pressable').find((node) =>
      node.findAllByType('Text').some((text) => text.props.children === `cadastroProfissional.${label}`),
    );
  }

  async function press(label: string) {
    const action = button(label);
    expect(action).toBeDefined();
    await act(async () => action?.props.onPress());
  }

  function content() {
    return renderer!.root.findAllByType('Text').map((node) => node.props.children).flat();
  }

  async function render() {
    await act(async () => {
      const element = createElement(BackupSyncSection, { backup });
      if (renderer) renderer.update(element);
      else renderer = TestRenderer.create(element);
    });
  }

  async function input(campo: keyof typeof dados, value: string) {
    const field = renderer!.root.findAllByType('TextInput').find((i) => i.props.accessibilityLabel === `cadastroProfissional.${campo}`);
    expect(field).toBeDefined();
    await act(async () => field?.props.onChangeText(value));
    await act(async () => field?.props.onBlur());
  }

  it('exibe a entrada sem conta e consulta o pedido só quando a conta abre o cadastro', async () => {
    setAccount(null);
    await render();
    expect(content()).toContain('cadastroProfissional.entrar');
    expect(button('abrir')).toBeUndefined();
    expect(fetchFn).not.toHaveBeenCalled();

    setAccount(email);
    await render();
    fetchFn.mockResolvedValueOnce(Response.json({ pedido: null }));
    await press('abrir');
    expect(fetchFn).toHaveBeenCalledWith(`${apiUrl}/cadastro-profissional`, expect.objectContaining({
      method: 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-da-conta' },
    }));
    expect(content()).toContain('cadastroProfissional.nome');
    expect(content()).toContain('cadastroProfissional.conselhoRegional');
  });

  it('acompanha envio, pendência e aprovação pelo contrato HTTP real do app', async () => {
    const resposta = Promise.withResolvers<Response>();
    fetchFn.mockResolvedValueOnce(Response.json({ pedido: null }))
      .mockReturnValueOnce(resposta.promise)
      .mockResolvedValueOnce(Response.json({ pedido: { ...pendente, estado: 'APROVADO', revisadoEm, acessoProfissional: 'ATENDIMENTO' } }))
      .mockResolvedValueOnce(Response.json({ acessoLiberado: false }))
      .mockResolvedValueOnce(Response.json({ pedido: { ...pendente, estado: 'APROVADO', revisadoEm, acessoProfissional: 'ATENDIMENTO' } }))
      .mockResolvedValueOnce(Response.json({ acessoLiberado: true }));
    await render();
    await press('abrir');
    await input('nome', ` ${dados.nome} `);
    await input('numeroRegistro', 'sem número');
    expect(content()).toContain('cadastroProfissional.registroInvalido');
    await press('enviar');
    expect(content()).toContain('cadastroProfissional.campoInvalido');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await input('numeroRegistro', ` ${dados.numeroRegistro} `);
    await input('conselhoRegional', ` ${dados.conselhoRegional} `);
    await press('enviar');
    expect(button('enviando')?.props.disabled).toBe(true);
    expect(fetchFn).toHaveBeenLastCalledWith(`${apiUrl}/cadastro-profissional`, expect.objectContaining({
      method: 'POST', body: JSON.stringify(dados),
    }));

    await act(async () => resposta.resolve(Response.json(pendente, { status: 201 })));
    expect(content()).toContain('cadastroProfissional.estado.PENDENTE');
    expect(content()).toContain('cadastroProfissional.detalhe.PENDENTE');
    expect(content()).not.toContain('Convidar aluno');
    expect(button('enviar')).toBeUndefined();
    await press('atualizar');
    expect(content()).toContain('cadastroProfissional.estado.APROVADO');
    expect(content()).toContain('cadastroProfissional.revisadoEm');
    expect(content()).not.toContain('Convidar aluno');
    expect(fetchFn).toHaveBeenLastCalledWith(`${apiUrl}/piloto-profissional`, {
      method: 'GET', headers: { Authorization: 'Bearer token-da-conta' },
    });
    await press('atualizar');
    expect(content()).toContain('Convidar aluno');
  });

  it('permite repetir consultas e envios falhos preservando o formulário', async () => {
    fetchFn.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ pedido: null }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ pedido: { ...pendente, estado: 'RECUSADO', revisadoEm } }));
    await render();
    await press('abrir');
    expect(content()).toContain('cadastroProfissional.erroConsulta');
    await press('tentarNovamente');
    await input('nome', dados.nome);
    await input('numeroRegistro', dados.numeroRegistro);
    await input('conselhoRegional', dados.conselhoRegional);
    await press('enviar');
    expect(content()).toContain('cadastroProfissional.erroEnvio');
    expect(renderer!.root.findAllByType('TextInput').map((i) => i.props.value)).toContain(dados.nome);
    await press('enviar');
    expect(content()).toContain('cadastroProfissional.estado.RECUSADO');
    expect(button('enviar')).toBeUndefined();
    await press('fechar');
    expect(content()).not.toContain('cadastroProfissional.estado.RECUSADO');
  });

  it('descarta o estado da tela quando a conta muda e exibe só o resultado atual', async () => {
    const emAndamento = Promise.withResolvers<Response>();
    fetchFn.mockReturnValueOnce(emAndamento.promise).mockResolvedValueOnce(Response.json({ pedido: null }));
    await render();
    await press('abrir');
    expect(content()).toContain('cadastroProfissional.carregando');
    setAccount('outra@example.test');
    await render();
    expect(button('abrir')).toBeDefined();
    await press('abrir');
    await act(async () => emAndamento.resolve(Response.json({ pedido: pendente })));
    expect(content()).not.toContain(dados.nome);
    expect(button('enviar')).toBeDefined();
  });

  it('pede o anexo obrigatório, valida a seleção e envia a correção na rodada do titular', async () => {
    const motivo = 'Anexe a CIP vigente.';
    const pedido = { ...pendente, estado: 'CIP_SOLICITADA', rodada: 2, revisadoEm, motivo };
    const corrigido = { ...pendente, nome: 'Maria Corrigida', rodada: 3, temCip: true };
    const arquivo = new File(['imagem sintética'], 'foto-privada.png', { type: 'image/png' });
    fetchFn.mockResolvedValueOnce(Response.json({ pedido }))
      .mockResolvedValueOnce(Response.json(corrigido));
    getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null })
      .mockResolvedValueOnce({ canceled: false, assets: [{ name: 'teste.pdf', mimeType: 'application/pdf', size: 10 }] })
      .mockResolvedValueOnce({ canceled: false, assets: [{
        name: arquivo.name, mimeType: arquivo.type, size: arquivo.size, file: arquivo, uri: URL.createObjectURL(arquivo),
      }] });

    await render();
    await press('abrir');
    expect(content()).toContain(motivo);
    await press('corrigir');
    await press('reapresentar');
    expect(content()).toContain('cadastroProfissional.faltaCip');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await press('selecionarCip');
    await press('selecionarCip');
    expect(content()).toContain('cadastroProfissional.formatoCip');
    await press('selecionarCip');
    expect(content()).toContain(arquivo.name);
    await input('nome', corrigido.nome);
    await press('reapresentar');

    const [url, requisicao] = fetchFn.mock.lastCall!;
    expect(url).toBe(`${apiUrl}/cadastro-profissional/reapresentacao`);
    expect(requisicao).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token-da-conta' } });
    const corpo = requisicao?.body as FormData;
    expect(corpo.get('nome')).toBe(corrigido.nome);
    expect(corpo.get('rodada')).toBe('2');
    expect(corpo.get('cip')).toMatchObject({ name: 'cip.png', type: 'image/png', size: arquivo.size });
    expect(content()).toContain('cadastroProfissional.estado.PENDENTE');
    expect(content()).not.toContain(motivo);
    expect(button('abrirCip')).toBeDefined();
  });

  it('abre a CIP com a sessão atual e confirma o encerramento com opção de repetir após falha', async () => {
    const pedido = { ...pendente, estado: 'APROVADO', revisadoEm, temCip: true };
    const fechado = { ...pendente, estado: 'ENCERRADO', revisadoEm, encerradoEm: revisadoEm };
    const uriImagem = 'data:image/png;base64,AQID';
    class LeitorDeImagem {
      result = uriImagem;
      onload?: () => void;
      readAsDataURL() { this.onload?.(); }
    }
    vi.stubGlobal('FileReader', LeitorDeImagem);
    fetchFn.mockResolvedValueOnce(Response.json({ pedido }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(fechado));

    await render();
    await press('abrir');
    await press('abrirCip');
    expect(content()).toContain('cadastroProfissional.erroAbrirCip');
    await press('abrirCip');
    expect(fetchFn).toHaveBeenLastCalledWith(`${apiUrl}/cadastro-profissional/${pedido.id}/cip`, expect.objectContaining({
      method: 'GET', headers: { Authorization: 'Bearer token-da-conta' },
    }));
    expect(renderer!.root.findByType('Image').props).toMatchObject({ source: { uri: uriImagem }, cachePolicy: 'none' });
    await press('fecharCip');
    expect(renderer!.root.findAllByType('Image')).toHaveLength(0);
    await press('encerrar');
    expect(content()).toContain('cadastroProfissional.exclusaoCip');
    await press('manterCadastro');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    await press('encerrar');
    await press('confirmarEncerramento');
    expect(content()).toContain('cadastroProfissional.erroEncerrar');
    await press('confirmarEncerramento');
    expect(fetchFn).toHaveBeenLastCalledWith(`${apiUrl}/cadastro-profissional`, expect.objectContaining({ method: 'DELETE' }));
    expect(content()).toContain('cadastroProfissional.estado.ENCERRADO');
    expect(button('abrirCip')).toBeUndefined();
    expect(button('encerrar')).toBeUndefined();
  });

  it('exibe consulta por vencimento, exige CIP atual e atualiza o estado após revisão', async () => {
    const vencido: PedidoCadastroProfissional = {
      ...pendente, estado: 'APROVADO', revisadoEm, acessoProfissional: 'CONSULTA',
      motivoRevalidacao: 'VENCIMENTO', validadeCip: '2026-11-30', revisaoAnualEm: '2027-11-25',
    };
    const emAnalise: PedidoCadastroProfissional = { ...vencido, estado: 'PENDENTE', rodada: 2, temCip: true };
    const vigente: PedidoCadastroProfissional = {
      ...emAnalise, estado: 'APROVADO', acessoProfissional: 'ATENDIMENTO',
      validadeCip: '2028-06-30', motivoRevalidacao: undefined,
    };
    const arquivo = new File(['imagem sintética'], 'revalidacao.png', { type: 'image/png' });
    fetchFn.mockResolvedValueOnce(Response.json({ pedido: vencido }))
      .mockResolvedValueOnce(Response.json(emAnalise))
      .mockResolvedValueOnce(Response.json({ pedido: vigente }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [{
      name: arquivo.name, mimeType: arquivo.type, size: arquivo.size, file: arquivo, uri: URL.createObjectURL(arquivo),
    }] });

    await render();
    await press('abrir');
    expect(content()).toEqual(expect.arrayContaining([
      'cadastroProfissional.acesso.CONSULTA', 'cadastroProfissional.revisaoCref.VENCIMENTO',
      'cadastroProfissional.validadeCip 30/11/2026', 'cadastroProfissional.revisaoAnualEm',
    ]));
    expect(content()).not.toContain('Convidar aluno');
    await press('revalidar');
    expect(content()).toContain('cadastroProfissional.instrucoesRevalidacao');
    await press('reapresentar');
    expect(content()).toContain('cadastroProfissional.faltaCip');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await press('selecionarCip');
    await press('reapresentar');
    expect((fetchFn.mock.lastCall?.[1]?.body as FormData).get('cip')).toMatchObject({ type: 'image/png' });
    expect(content()).toContain('cadastroProfissional.estado.PENDENTE');
    expect(content()).toContain('cadastroProfissional.acesso.CONSULTA');
    expect(button('revalidar')).toBeUndefined();
    await press('atualizar');
    expect(content()).toContain('cadastroProfissional.acesso.ATENDIMENTO');
    expect(content()).not.toContain('cadastroProfissional.revisaoCref.VENCIMENTO');
    expect(content()).toContain('Algo falhou. Verifique sua conexão e tente novamente.');
    expect(content()).not.toContain('Convidar aluno');
  });

  it('impede a requisição se a conta esperada não estiver mais conectada', async () => {
    setAccount(null);
    await expect(client.consultar(email)).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
