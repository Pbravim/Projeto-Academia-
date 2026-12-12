import type { ConsultaConviteAcompanhamento, EmailVerificationStatusDto } from '@academia/contracts';
import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { ConviteAcompanhamentoApi, ConviteAcompanhamentoApiError } from '../../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { convitePendenteStore, tokenDoLink } from '../../infrastructure/convites-acompanhamento/ConvitePendenteStore';
import type { ContaPerfilDependencies } from '../perfil/components/BackupSyncSection';

import { EntradaConvite } from './EntradaConvite';
import { EnviarConviteForm } from './EnviarConviteForm';

const mock = vi.hoisted(() => ({
  getInitialURL: vi.fn<() => Promise<string | null>>(),
  listener: undefined as ((event: { url: string }) => void) | undefined,
  removeListener: vi.fn(),
  secureStore: new Map<string, string>(),
}));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));

vi.mock('react-native', () => ({
  Modal: host('Modal'),
  ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'),
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  TextInput: host('TextInput'),
  Platform: { OS: 'android' },
  StyleSheet: { create: (s: unknown) => s },
  Linking: {
    getInitialURL: mock.getInitialURL,
    addEventListener: vi.fn((_event: string, listener: NonNullable<typeof mock.listener>) => {
      mock.listener = listener;
      return { remove: mock.removeListener };
    }),
  },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  isAvailableAsync: async () => true,
  getItemAsync: async (key: string) => mock.secureStore.get(key),
  setItemAsync: async (key: string, value: string) => { mock.secureStore.set(key, value); },
  deleteItemAsync: async (key: string) => { mock.secureStore.delete(key); },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_, key) => String(key) }) }));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR',
  useT: () => (key: string) => key,
  translate: (_locale: string, key: string) => key,
}));

const token = '91ab'.repeat(16);
const link = `academia://convite#token=${token}`;
const email = 'aluno@example.test';
const code = 'dcba'.repeat(6);
const disponivel = { estado: 'disponivel', expiraEm: new Date().toISOString(), personal: 'Personal Exemplo' } as const;
const verificationStatus = (state: EmailVerificationStatusDto['state']) => ({ state, retryAt: null, email });

function fixture(account: string | null) {
  let current = account;
  const session = {
    get email() { return current; },
    isAuthenticated: () => current !== null,
    login: vi.fn(async (address: string) => { current = address; }),
    register: vi.fn(async (address: string) => { current = address; }),
    logout: vi.fn(async () => { current = null; }),
    restore: vi.fn(async () => undefined),
  };
  const backup: ContaPerfilDependencies = {
    session,
    syncNow: async () => ({ status: 'synced', at: Date.now() }),
    restore: session.restore,
    emailVerification: {
      status: vi.fn(async () => verificationStatus('unverified')),
      request: vi.fn(async () => verificationStatus('sent')),
      confirm: vi.fn(async () => ({ result: 'confirmed' as const, status: verificationStatus('verified') })),
    },
  };
  const api = {
    consultar: vi.fn<(credential: string) => Promise<ConsultaConviteAcompanhamento>>().mockResolvedValue(disponivel),
    aceitar: vi.fn().mockResolvedValue({ estado: 'aceito', vinculoId: 'vinculo' }),
  };
  return { backup, session, api };
}

describe('Convite no app', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    mock.getInitialURL.mockReset().mockResolvedValue(null);
    mock.secureStore.clear();
  });
  afterEach(async () => {
    await act(async () => { renderer?.unmount(); });
    renderer = undefined;
  });

  async function render(element: ReactElement) {
    await act(async () => { renderer = TestRenderer.create(element); });
  }
  function texts() {
    return renderer!.root.findAllByType('Text').map((node) => node.props.children);
  }
  async function press(label: string) {
    const node = renderer!.root.findAllByType('Pressable').find((pressable) =>
      pressable.findAllByType('Text').some((child) => child.props.children === label),
    );
    expect(node?.props.disabled).toBe(false);
    await act(async () => { node!.props.onPress(); });
  }
  async function enter(label: string, value: string) {
    const input = renderer!.root.findAllByType('TextInput').find((node) => node.props.accessibilityLabel === label);
    expect(input).toBeDefined();
    await act(async () => { input!.props.onChangeText(value); });
  }
  async function credentials() {
    await enter('perfil.backup.emailPlaceholder', email);
    await enter('perfil.backup.senhaPlaceholder', 'a'.repeat(12));
  }

  it('retoma após fechar o processo, criar conta e confirmar o código de e-mail', async () => {
    mock.getInitialURL.mockResolvedValueOnce(link);
    const { backup, session, api } = fixture(null);
    api.consultar.mockResolvedValueOnce({ estado: 'confirmar-email' });
    const screen = <EntradaConvite backup={backup} api={api} />;
    await render(screen);
    expect(await convitePendenteStore.carregar()).toBe(token);
    expect(api.consultar).not.toHaveBeenCalled();
    await act(async () => { renderer!.unmount(); });
    await render(screen);
    await press('perfil.backup.semConta');
    await enter('perfil.backup.nomePlaceholder', 'Aluno');
    await credentials();
    await press('perfil.backup.criarConta');
    expect(session.register).toHaveBeenCalledWith(email, 'a'.repeat(12), 'Aluno');
    expect(api.consultar).toHaveBeenCalledWith(token);
    expect(texts()).toContain('Confirme seu e-mail para continuar com o convite.');
    await press('Enviar código');
    await enter('Código de confirmação', code);
    await press('Confirmar e-mail');
    expect(api.consultar).toHaveBeenCalledTimes(2);
    expect(texts()).toContain('Personal Exemplo');
    await press('Aceitar convite');
    expect(api.aceitar).toHaveBeenCalledWith(token);
    expect(texts()).toContain('Convite aceito. Seu vínculo de acompanhamento foi ativado.');
    expect(await convitePendenteStore.carregar()).toBeNull();
    await press('Fechar');
    expect(texts()).toEqual([]);
  });

  it('trata um link aberto com o app em execução, troca de conta e recupera falha de conexão', async () => {
    const { backup, session, api } = fixture('outra@example.test');
    api.consultar.mockResolvedValueOnce({ estado: 'conta-incorreta' }).mockRejectedValueOnce(new Error());
    await render(<EntradaConvite backup={backup} api={api} />);
    await act(async () => { mock.listener?.({ url: link }); });
    expect(texts()).toContain('Este convite foi enviado para outro endereço. Entre com a conta que recebeu o e-mail.');
    await press('Trocar de conta');
    await credentials();
    await press('perfil.backup.entrar');
    expect(session.login).toHaveBeenCalledWith(email, 'a'.repeat(12));
    expect(texts()).toContain('Algo falhou. Verifique sua conexão e tente novamente.');
    await press('Tentar novamente');
    expect(texts()).toContain('Personal Exemplo');
    expect(api.aceitar).not.toHaveBeenCalled();
    expect(await convitePendenteStore.carregar()).toBe(token);
    await press('Fechar e descartar convite');
    expect(await convitePendenteStore.carregar()).toBeNull();
  });

  it('descarta convites que o servidor marca como expirados', async () => {
    const { backup, api } = fixture(email);
    api.consultar.mockResolvedValueOnce({ estado: 'expirado' });
    mock.getInitialURL.mockResolvedValueOnce(link);
    await render(<EntradaConvite backup={backup} api={api} />);
    expect(texts()).toContain('Este convite expirou. Peça um novo convite ao seu personal.');
    expect(await convitePendenteStore.carregar()).toBeNull();
    expect(api.aceitar).not.toHaveBeenCalled();
  });

  it.each([
    [{ estado: 'aceito', vinculoId: 'vinculo' }, 'Convite aceito. Seu vínculo de acompanhamento foi ativado.'],
    [{ estado: 'expirado' }, 'Este convite expirou. Peça um novo convite ao seu personal.'],
  ] as const)('retoma um aceite em espera e exibe a situação atual %s', async (resultado, mensagem) => {
    const { backup, api } = fixture(email);
    const expiraEm = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const espera = { estado: 'aguardando-vaga', expiraEm } as const;
    api.aceitar.mockResolvedValueOnce(espera);
    mock.getInitialURL.mockResolvedValueOnce(link);
    const screen = <EntradaConvite backup={backup} api={api} />;
    await render(screen);
    await press('Aceitar convite');
    expect(texts()).toContain('Aceite aguardando vaga. Seu personal atingiu o limite de alunos ativos.');
    await press('Fechar');
    expect(await convitePendenteStore.carregar()).toBe(token);
    expect(texts()).toEqual([]);

    await act(async () => { renderer!.unmount(); });
    if (resultado.estado === 'aceito') api.consultar.mockResolvedValueOnce(espera);
    api.consultar.mockResolvedValueOnce(resultado);
    const diasDepoisDoAceite = resultado.estado === 'expirado' ? 8 : 4;
    const relogio = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + diasDepoisDoAceite * 86_400_000);
    try {
      await render(screen);
      if (resultado.estado === 'aceito') {
        expect(texts()).toContain('Aceite aguardando vaga. Seu personal atingiu o limite de alunos ativos.');
        await press('Verificar situação');
      }
      expect(texts()).toContain(mensagem);
      expect(api.aceitar).toHaveBeenCalledTimes(1);
      expect(await convitePendenteStore.carregar()).toBeNull();
    } finally {
      relogio.mockRestore();
    }
  });

  describe('retorno com sessões anteriores', () => {
    const impressao = 'c'.repeat(64);
    const retorno = { quantidade: 3, primeiraConcluidaEm: '2026-01-10T10:00:00Z', ultimaConcluidaEm: '2026-03-10T10:00:00Z', impressao };
    const opcao = 'Compartilhar 3 sessões concluídas das fichas deste personal';
    const checkbox = () => renderer!.root.findAll((node) => node.props.accessibilityRole === 'checkbox' && node.props.onPress);

    it('mostra a opção marcada só no retorno elegível e envia a escolha confirmada', async () => {
      const { backup, api } = fixture(email);
      api.consultar.mockResolvedValueOnce({ ...disponivel, retorno });
      mock.getInitialURL.mockResolvedValueOnce(link);
      await render(<EntradaConvite backup={backup} api={api} />);
      const [opcaoRetorno] = checkbox();
      expect(opcaoRetorno.props).toMatchObject({ accessibilityLabel: opcao, accessibilityState: { checked: true } });
      expect(texts()).toContain('Fotos, avaliações, conversas e outras autorizações anteriores não são compartilhadas. Você pode revogar este acesso depois no vínculo.');
      expect(opcaoRetorno.props.style({ pressed: false })[0]).toMatchObject({ minHeight: 48 });
      await press('Aceitar convite');
      expect(api.aceitar).toHaveBeenCalledWith(token, { compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: impressao });
    });

    it('permite desmarcar e preserva a escolha após falha de envio', async () => {
      const { backup, api } = fixture(email);
      api.consultar.mockResolvedValue({ ...disponivel, retorno });
      api.aceitar.mockRejectedValueOnce(new Error('rede'));
      mock.getInitialURL.mockResolvedValueOnce(link);
      await render(<EntradaConvite backup={backup} api={api} />);
      await act(async () => { checkbox()[0].props.onPress(); });
      expect(checkbox()[0].props.accessibilityState).toEqual({ checked: false });
      await press('Aceitar convite');
      expect(texts()).toContain('Algo falhou. Verifique sua conexão e tente novamente.');
      await press('Tentar novamente');
      expect(checkbox()[0].props.accessibilityState).toEqual({ checked: false });
      await press('Aceitar convite');
      expect(api.aceitar.mock.calls).toEqual([
        [token, { compartilharSessoesAnteriores: false, impressaoSessoesAnteriores: impressao }],
        [token, { compartilharSessoesAnteriores: false, impressaoSessoesAnteriores: impressao }],
      ]);
    });

    it('volta a marcar ao trocar de conta e pede nova prévia quando o histórico mudou', async () => {
      const { backup, session, api } = fixture('outra@example.test');
      api.consultar.mockResolvedValue({ ...disponivel, retorno });
      api.aceitar.mockRejectedValueOnce(new NotAuthenticatedError()).mockResolvedValueOnce({ estado: 'retorno-alterado' });
      mock.getInitialURL.mockResolvedValueOnce(link);
      await render(<EntradaConvite backup={backup} api={api} />);
      await act(async () => { checkbox()[0].props.onPress(); });
      expect(checkbox()[0].props.accessibilityState).toEqual({ checked: false });
      await press('Aceitar convite');
      expect(session.logout).toHaveBeenCalled();
      expect(checkbox()).toEqual([]);
      await credentials();
      await press('perfil.backup.entrar');
      expect(checkbox()[0].props.accessibilityState).toEqual({ checked: true });
      await press('Aceitar convite');
      expect(texts()).toContain('Seu histórico anterior mudou desde que você abriu o convite. Revise a escolha e aceite novamente.');
      await press('Revisar escolha');
      expect(checkbox()[0].props.accessibilityState).toEqual({ checked: true });
    });

    it('mantém o corpo do aceite sem escolha quando não há histórico elegível', async () => {
      const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ estado: 'aceito', vinculoId: 'v' })));
      const api = new ConviteAcompanhamentoApi('https://api.example.test', async () => 'sessao', fetchFn);
      await api.aceitar(token);
      await api.aceitar(token, { compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: impressao });
      expect(fetchFn.mock.calls.map(([, init]) => init?.body)).toEqual([
        JSON.stringify({ token }),
        JSON.stringify({ token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: impressao }),
      ]);
    });
  });

  it('limita o escopo do link e a retenção local', async () => {
    expect(tokenDoLink(`academia://outra-rota#token=${token}`)).toBeNull();
    expect(tokenDoLink(`academia://convite?token=${token}`)).toBeNull();
    expect(tokenDoLink(link)).toBe(token);
    await convitePendenteStore.salvar(token);
    const date = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 72 * 3_600_000);
    try {
      expect(await convitePendenteStore.carregar()).toBeNull();
      expect(mock.secureStore.size).toBe(0);
    } finally {
      date.mockRestore();
    }
  });

  it('valida o e-mail de envio, preserva o endereço após falha e permite reenviar', async () => {
    const enviar = vi.fn().mockResolvedValueOnce({ estado: 'falha-entrega' }).mockResolvedValue({ estado: 'enviado' });
    await render(<EnviarConviteForm api={{ enviar }} />);
    await enter('E-mail do aluno', 'inválido');
    await press('Enviar convite');
    expect(texts()).toContain('Digite um endereço de e-mail válido.');
    expect(enviar).not.toHaveBeenCalled();
    await enter('E-mail do aluno', email);
    await press('Enviar convite');
    expect(texts()).toContain('O envio não foi confirmado. Tente enviar o convite novamente.');
    await press('Enviar convite');
    expect(enviar.mock.calls).toEqual([[email], [email]]);
    expect(texts()).toContain('Convite enviado.');
  });

  it('carrega a credencial somente no corpo e expõe falhas HTTP sem reutilizar conteúdo da resposta', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(disponivel)))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(token, { status: 403 }));
    const base = 'https://api.example.test/api/v1';
    const api = new ConviteAcompanhamentoApi(base, async () => 'sessao', fetchFn);
    expect(await api.consultar(token)).toEqual(disponivel);
    expect(fetchFn).toHaveBeenCalledWith(`${base}/convites-acompanhamento/consultar`, {
      method: 'POST',
      headers: { Authorization: 'Bearer sessao', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    await expect(api.aceitar(token)).rejects.toMatchObject({ name: 'NotAuthenticatedError' });
    await expect(api.enviar(email)).rejects.toBeInstanceOf(ConviteAcompanhamentoApiError);
  });
});
