import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSession } from '../../application/auth/AuthSession';
import { AuthApiClient } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens } from '../../infrastructure/auth/TokenStore';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

const nativo = vi.hoisted(() => ({ locale: 'pt-BR' }));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  ActivityIndicator: host('ActivityIndicator'), StyleSheet: { create: (s: unknown) => s },
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../email-verification/EmailVerificationSection', () => ({ EmailVerificationSection: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_, name) => String(name) }) }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => nativo.locale, translate: (_: string, key: string) => key }));

const email = 'conta@example.test';
const codigo = 'abcd'.repeat(6);
const senhaFake = (letra: string, tamanho = 12) => letra.repeat(tamanho);
const jwt = `h.${btoa(JSON.stringify({ sub: 'u1', exp: 4_000_000_000 }))}.s`;
const vazio = () => new Response(null, { status: 204 });
const recusa = (status: number, code?: string) => new Response(JSON.stringify({ code }), { status });

/** A tela do Perfil com a sessão e o cliente HTTP de verdade: só o `fetch` é falso. */
describe('senha da conta no Perfil', () => {
  let renderer: ReactTestRenderer;
  const buscar = vi.fn<typeof fetch>();

  beforeEach(() => { buscar.mockReset(); nativo.locale = 'pt-BR'; });
  afterEach(async () => {
    await act(async () => { renderer?.unmount(); });
    vi.useRealTimers();
  });

  async function abrir(tokens: StoredTokens | null) {
    const store = { load: async () => tokens, save: vi.fn(async () => undefined), clear: async () => undefined };
    const session = new AuthSession(new AuthApiClient('https://api.test', buscar), store);
    const backup = { session, restore: () => session.restore(), syncNow: async () => ({ status: 'synced' }), emailVerification: {} };
    await act(async () => { renderer = TestRenderer.create(<BackupSyncSection backup={backup as never} />); });
    return { session, store };
  }
  const textos = () => renderer.root.findAllByType('Text').map((no) => no.props.children as unknown);
  const botao = (rotulo: string) => renderer.root.findAllByType('Pressable')
    .find((no) => no.findAllByType('Text').some((texto) => texto.props.children === rotulo));
  const tocar = async (rotulo: string) => {
    expect(botao(rotulo)?.props.disabled).toBeFalsy();
    await act(async () => { botao(rotulo)!.props.onPress(); });
  };
  const campo = (rotulo: string) => renderer.root.findAllByType('TextInput').find((no) => no.props.accessibilityLabel === rotulo)!;
  const digitar = (rotulo: string, valor: string) => act(async () => { campo(rotulo).props.onChangeText(valor); });
  const alertas = () => renderer.root.findAllByType('Text').filter((no) => no.props.accessibilityRole === 'alert').map((no) => no.props.children as unknown);
  const pedidos = () => buscar.mock.calls.map(([url, init]) => [String(url).replace('https://api.test', ''), JSON.parse(init!.body as string)]);

  it('esqueci: e-mail, código e senha nova, e volta para entrar com o aviso', async () => {
    buscar.mockImplementation(async () => vazio());
    await abrir(null);
    await digitar('perfil.backup.emailPlaceholder', ` ${email} `);
    await tocar('Esqueci minha senha');
    expect(campo('E-mail da conta').props.value).toBe(` ${email} `);
    await tocar('Enviar código');
    expect(textos()).toContain('Se o e-mail estiver cadastrado, o código chega em instantes e vale por 15 minutos. Um novo pedido só vale depois de 1 minuto, até 5 por hora: se você acabou de pedir, use o último código recebido.');

    expect(botao('Salvar senha nova')!.props.disabled).toBe(true);
    await digitar('Código recebido', ` ${codigo} `);
    await digitar('Senha nova', senhaFake('n', 7));
    expect(botao('Salvar senha nova')!.props.disabled).toBe(true);
    await digitar('Senha nova', senhaFake('n'));
    expect(campo('Senha nova').props.secureTextEntry).toBe(true);
    await tocar('Salvar senha nova');

    expect(pedidos()).toEqual([
      ['/auth/senha/esqueci', { email }],
      ['/auth/senha/redefinir', { email, codigo, novaSenha: senhaFake('n') }],
    ]);
    expect(textos()).toContain('Senha alterada. Entre com a senha nova.');
    expect(campo('perfil.backup.emailPlaceholder').props.value).toBe(email);
    expect(campo('perfil.backup.senhaPlaceholder').props.value).toBe('');
  });

  it('esqueci: código recusado mostra o erro e deixa tentar de novo; o reenvio espera um minuto', async () => {
    vi.useFakeTimers();
    buscar.mockResolvedValueOnce(vazio()).mockResolvedValueOnce(recusa(400, 'CODIGO_SENHA_INVALIDO')).mockResolvedValueOnce(vazio());
    await abrir(null);
    await tocar('Esqueci minha senha');
    expect(botao('Enviar código')!.props.disabled).toBe(true);
    await digitar('E-mail da conta', email);
    await tocar('Enviar código');
    await digitar('Código recebido', codigo);
    await digitar('Senha nova', senhaFake('n'));
    await tocar('Salvar senha nova');
    expect(alertas()).toEqual(['Código inválido ou expirado. Confira o mais recente ou peça outro.']);
    expect(campo('Código recebido').props.value).toBe(codigo);

    expect(botao('Reenviar código')!.props.disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await tocar('Reenviar código');
    expect(pedidos()[2]).toEqual(['/auth/senha/esqueci', { email }]);
    expect(alertas()).toEqual([]);
    expect(botao('Reenviar código')!.props.disabled).toBe(true);
  });

  it('esqueci: sem resposta fica no passo do e-mail, e dá para voltar a entrar', async () => {
    buscar.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(recusa(429));
    await abrir(null);
    await tocar('Esqueci minha senha');
    await digitar('E-mail da conta', email);
    await tocar('Enviar código');
    expect(alertas()).toEqual(['Sem resposta do servidor. Confira a conexão e tente de novo.']);
    await tocar('Enviar código');
    expect(alertas()).toEqual(['Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.']);
    await tocar('Voltar para entrar');
    expect(botao('perfil.backup.entrar')).toBeDefined();
  });

  it('esqueci: em inglês, e só no modo de entrar', async () => {
    nativo.locale = 'en-US';
    await abrir(null);
    expect(botao('Forgot my password')).toBeDefined();
    await tocar('perfil.backup.semConta');
    expect(botao('Forgot my password')).toBeUndefined();
  });

  it('trocar: senha atual errada avisa e mantém a sessão; a certa guarda os tokens novos', async () => {
    const novos = { accessToken: jwt, refreshToken: 'novo' };
    buscar.mockResolvedValueOnce(recusa(400, 'SENHA_ATUAL_INCORRETA')).mockResolvedValueOnce(new Response(JSON.stringify(novos)));
    const { session, store } = await abrir({ email, accessToken: jwt, refreshToken: 'antigo' });
    expect(botao('Esqueci minha senha')).toBeUndefined();
    await tocar('Trocar senha');
    await digitar('Senha atual', senhaFake('e'));
    await digitar('Senha nova', senhaFake('n'));
    await tocar('Salvar senha nova');
    expect(alertas()).toEqual(['A senha atual está incorreta.']);
    expect(session.isAuthenticated()).toBe(true);

    await digitar('Senha atual', senhaFake('a'));
    await tocar('Salvar senha nova');
    expect(store.save).toHaveBeenCalledWith({ email, ...novos });
    expect(textos()).toContain('Senha trocada. Os outros aparelhos terão de entrar de novo.');
    expect(renderer.root.findAllByType('TextInput')).toHaveLength(0);
  });

  it('trocar: sem resposta, avisa que a senha pode já ter mudado; a sessão recusada leva a entrar de novo, com o motivo', async () => {
    buscar.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(recusa(401)).mockResolvedValueOnce(recusa(401));
    const { session } = await abrir({ email, accessToken: jwt, refreshToken: 'antigo' });
    await tocar('Trocar senha');
    await digitar('Senha atual', senhaFake('a'));
    await digitar('Senha nova', senhaFake('n'));
    await tocar('Salvar senha nova');
    expect(alertas()).toEqual(['Sem resposta do servidor. A senha pode já ter sido trocada: se a atual não funcionar, saia da conta e entre com a senha nova.']);
    await tocar('Salvar senha nova');
    expect(pedidos()[2]).toEqual(['/auth/refresh', { refreshToken: 'antigo' }]);
    expect(session.isAuthenticated()).toBe(false);
    expect(botao('perfil.backup.entrar')).toBeDefined();
    expect(textos()).toContain('perfil.backup.sessaoExpirada');
  });

  it('sair da conta por vontade própria não mostra o aviso de sessão expirada', async () => {
    await abrir({ email, accessToken: jwt, refreshToken: 'antigo' });
    await tocar('perfil.backup.sair');
    expect(botao('perfil.backup.entrar')).toBeDefined();
    expect(textos()).not.toContain('perfil.backup.sessaoExpirada');
  });

  it('trocar: a senha nova é medida em bytes, como na API', async () => {
    await abrir({ email, accessToken: jwt, refreshToken: 'antigo' });
    await tocar('Trocar senha');
    await digitar('Senha atual', senhaFake('a'));
    for (const [senha, recusada] of [[senhaFake('é', 36), false], [senhaFake('é', 37), true], [senhaFake('€', 24), false], [senhaFake('😀', 19), true]] as const) {
      await digitar('Senha nova', senha);
      expect(botao('Salvar senha nova')!.props.disabled).toBe(recusada);
    }
  });

  it('trocar: cancelar apaga o que foi digitado', async () => {
    await abrir({ email, accessToken: jwt, refreshToken: 'antigo' });
    await tocar('Trocar senha');
    await digitar('Senha atual', senhaFake('a'));
    await tocar('Cancelar');
    await tocar('Trocar senha');
    expect(campo('Senha atual').props.value).toBe('');
    expect(buscar).not.toHaveBeenCalled();
  });
});
