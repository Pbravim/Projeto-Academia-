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
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string) => key,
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
    setAccount(email);
  });

  afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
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
      .mockResolvedValueOnce(Response.json({ pedido: { ...pendente, estado: 'APROVADO', revisadoEm } }));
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

  it('impede a requisição se a conta esperada não estiver mais conectada', async () => {
    setAccount(null);
    await expect(client.consultar(email)).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
