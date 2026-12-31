import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSession } from '../../application/auth/AuthSession';
import { CHAVE_LIMPEZA_PENDENTE, criarContaNaNuvem } from '../../application/auth/contaNaNuvem';
import { criarDadosDaConta } from '../../application/auth/dadosDaConta';
import { AuthApiClient } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens } from '../../infrastructure/auth/TokenStore';
import { SQLiteDadosPorConta } from '../../infrastructure/persistence/sqlite/SQLiteDadosPorConta';
import type { SQLiteDatabaseClient } from '../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { createTestDatabase } from '../../test/db-setup';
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

const T = '2026-12-31T10:00:00.000Z';
const email = 'conta@example.test';
const senha = 's'.repeat(12);
const jwt = (conta: string) => `h.${btoa(JSON.stringify({ sub: conta, exp: 4_000_000_000 }))}.s`;
const vazio = () => new Response(null, { status: 204 });
const recusa = (status: number, code?: string) => new Response(JSON.stringify({ code }), { status });

/** O Perfil com sessão, regra de exclusão e SQLite de verdade: só o `fetch`, os arquivos e o compartilhar são falsos. */
describe('conta na nuvem, no Perfil', () => {
  let renderer: ReactTestRenderer;
  let db: SQLiteDatabaseClient;
  let session: AuthSession;
  let conta: ReturnType<typeof criarContaNaNuvem>;
  let dados: SQLiteDadosPorConta;
  let backup: object;
  let guardados: StoredTokens | null;
  const buscar = vi.fn<typeof fetch>();
  const esquecerArquivos = vi.fn<(conta: string) => void>();
  const compartilhar = vi.fn<(nome: string, conteudo: string, titulo: string) => Promise<void>>();
  const registrarErro = vi.fn();

  const ajustes = {
    getItem: async (chave: string) => (await db.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [chave]))?.value ?? null,
    setItem: (chave: string, valor: string) =>
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [chave, valor]),
  };
  const peso = (id: string) => db.run('INSERT INTO registros_peso (id, peso_kg, data_registro, updated_at) VALUES (?, 80, ?, ?)', [id, T, T]);
  const pesos = async () => (await db.getAll<{ id: string }>('SELECT id FROM registros_peso')).map(({ id }) => id);

  beforeEach(async () => {
    nativo.locale = 'pt-BR';
    for (const falso of [buscar, esquecerArquivos, compartilhar, registrarErro]) falso.mockReset();
    compartilhar.mockResolvedValue(undefined);
    db = createTestDatabase();
    guardados = { email, accessToken: jwt('u1'), refreshToken: 'r1' };
    session = new AuthSession(new AuthApiClient('https://api.test', buscar), {
      load: async () => guardados, save: async (tokens) => { guardados = tokens; }, clear: async () => { guardados = null; },
    });
    dados = new SQLiteDadosPorConta(db, ajustes, () => T, { tentativas: 2, intervaloMs: 1 });
    criarDadosDaConta({ sessao: session, dados, registrarErro });
    conta = criarContaNaNuvem({
      sessao: session, donoDaSessao: () => session.accountId, ajustes, dados, arquivos: { esquecer: esquecerArquivos },
      compartilhar, registrarErro, agora: () => new Date(T),
    });
    // Outra pessoa já usou o aparelho e tem registros guardados; depois entra a conta deste teste.
    await dados.acertar('u2');
    await peso('de-u2');
    await dados.acertar('u1');
    await peso('de-u1');
    await session.restore();
    backup = { session, restore: () => session.restore(), syncNow: async () => ({ status: 'synced' }), emailVerification: {}, conta };
    await act(async () => { renderer = TestRenderer.create(<BackupSyncSection backup={backup as never} />); });
  });
  afterEach(async () => { await act(async () => { renderer.unmount(); }); });

  const textos = () => renderer.root.findAllByType('Text').map((no) => no.props.children as unknown);
  const botao = (rotulo: string) => renderer.root.findAllByType('Pressable')
    .find((no) => no.findAllByType('Text').some((texto) => texto.props.children === rotulo));
  const tocar = async (rotulo: string) => {
    expect(botao(rotulo)?.props.disabled).toBeFalsy();
    await act(async () => { botao(rotulo)!.props.onPress(); await new Promise((resolve) => { setTimeout(resolve, 30); }); });
  };
  const campo = () => renderer.root.findAllByType('TextInput').find((no) => no.props.accessibilityLabel === 'Senha atual')!;
  const digitar = (valor: string) => act(async () => { campo().props.onChangeText(valor); });
  const alertas = () => renderer.root.findAllByType('Text').filter((no) => no.props.accessibilityRole === 'alert').map((no) => no.props.children as unknown);
  const pedidos = () => buscar.mock.calls.map(([url]) => String(url).replace('https://api.test', ''));

  it('explica o que some, exige a senha e, dando certo, limpa o aparelho e volta ao estado sem conta', async () => {
    buscar.mockResolvedValueOnce(vazio());
    await tocar('Excluir conta');
    expect(textos().join(' ')).toMatch(/Não há como desfazer.*perde o acesso.*continuam com seus alunos.*Neste aparelho.*assinatura/s);
    expect(botao('Excluir minha conta')!.props.disabled).toBe(true);
    expect(campo().props.secureTextEntry).toBe(true);
    await digitar(senha);
    await tocar('Excluir minha conta');

    const [[url, init]] = buscar.mock.calls;
    expect([url, init?.method, init?.body]).toEqual(['https://api.test/conta/excluir', 'POST', JSON.stringify({ senhaAtual: senha })]);
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${jwt('u1')}`);
    expect(session.isAuthenticated()).toBe(false);
    expect(guardados).toBeNull();
    expect(botao('perfil.backup.entrar')).toBeDefined();
    expect(textos()).toContain('Conta excluída. Os dados dela saíram do servidor e deste aparelho.');
    expect(textos()).not.toContain('perfil.backup.sessaoExpirada');
    expect(await pesos()).toEqual([]);
    expect(esquecerArquivos.mock.calls).toEqual([['u1']]);
    expect(await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE)).toBe('');
    // A outra conta do aparelho continua inteira, e a excluída não volta.
    await dados.acertar('u1');
    expect(await pesos()).toEqual([]);
    await dados.acertar('u2');
    expect(await pesos()).toEqual(['de-u2']);
  });

  it('senha errada, limite ou servidor fora: nada é apagado e a pessoa pode tentar de novo', async () => {
    buscar.mockResolvedValueOnce(recusa(400, 'SENHA_ATUAL_INCORRETA')).mockResolvedValueOnce(recusa(429)).mockResolvedValueOnce(recusa(500))
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    await tocar('Excluir conta');
    await digitar(senha);
    for (const mensagem of [/senha atual está incorreta/, /Muitas tentativas/, /Não foi possível concluir/, /pode já ter sido excluída/]) {
      await tocar('Excluir minha conta');
      expect(alertas()).toEqual([expect.stringMatching(mensagem)]);
    }
    expect(session.isAuthenticated()).toBe(true);
    expect(await pesos()).toEqual(['de-u1']);
    expect(esquecerArquivos).not.toHaveBeenCalled();
    await tocar('Cancelar');
    await tocar('Excluir conta');
    expect(campo().props.value).toBe('');
  });

  it('sessão recusada: renova e repete; se a renovação também é recusada, volta para entrar com o motivo e nada é apagado', async () => {
    buscar.mockResolvedValueOnce(recusa(401)).mockResolvedValueOnce(recusa(401));
    await tocar('Excluir conta');
    await digitar(senha);
    await tocar('Excluir minha conta');
    expect(pedidos()).toEqual(['/conta/excluir', '/auth/refresh']);
    expect(textos()).toContain('perfil.backup.sessaoExpirada');
    expect(esquecerArquivos).not.toHaveBeenCalled();
    // Guardados para quando a pessoa entrar de novo, não apagados.
    await dados.acertar('u1');
    expect(await pesos()).toEqual(['de-u1']);
  });

  const anotacoes = async () => JSON.parse(await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE) || '[]') as unknown[];
  const guardadosDe = async (id: string) => {
    if (!await db.getFirst("SELECT 1 FROM sqlite_master WHERE name = 'guardado_registros_peso'")) return [];
    return db.getAll('SELECT id FROM guardado_registros_peso WHERE conta_id = ?', [id]);
  };
  const semRede = () => new TypeError('Network request failed');
  /** Outra abertura do app: a memória se perde, o banco e o cofre não. */
  const reabrir = async () => {
    session = new AuthSession(new AuthApiClient('https://api.test', buscar), {
      load: async () => guardados, save: async (tokens) => { guardados = tokens; }, clear: async () => { guardados = null; },
    });
    criarDadosDaConta({ sessao: session, dados, registrarErro });
    conta = criarContaNaNuvem({
      sessao: session, donoDaSessao: () => session.accountId, ajustes, dados, arquivos: { esquecer: esquecerArquivos },
      compartilhar, registrarErro, agora: () => new Date(T),
    });
    await session.restore();
    await conta.retomarLimpeza();
  };

  const DUVIDA = 'Você saiu da conta. A exclusão que você pediu pode ter sido concluída: veja abaixo o que ficou neste aparelho.';
  /** Nada foi apagado: está tudo guardado para quando a conta entrar de novo. */
  const nadaApagado = async () => {
    expect(session.isAuthenticated()).toBe(false);
    expect(esquecerArquivos).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect(await guardadosDe('u1')).toEqual([{ id: 'de-u1' }]));
    expect(await conta.guardadas()).toEqual([{ conta: 'u1', email, exclusaoPedida: true }]);
    await conta.retomarLimpeza();
    expect(await guardadosDe('u1')).toEqual([{ id: 'de-u1' }]);
  };

  it('resposta perdida e, na nova tentativa, sessão recusada: nada é apagado sozinho, e o Perfil explica e oferece', async () => {
    buscar.mockRejectedValueOnce(semRede()).mockResolvedValueOnce(recusa(401)).mockResolvedValueOnce(recusa(401));
    await tocar('Excluir conta');
    await digitar(senha);
    await tocar('Excluir minha conta');
    expect(await anotacoes()).toEqual([{ conta: 'u1', email, situacao: 'pedida' }]);
    await tocar('Excluir minha conta');
    await nadaApagado();
    expect(textos()).toContain(DUVIDA);
    expect(textos()).not.toContain('perfil.backup.sessaoExpirada');
    expect(textos().join(' ')).toMatch(/exclusão de conta@example\.test pode ter sido concluída.*Se a conta ainda existir, entrar de novo traz os dados de volta/);

    await tocar('Apagar deste aparelho os dados dessa conta');
    await tocar('Apagar agora');
    expect(await guardadosDe('u1')).toEqual([]);
    expect(await guardadosDe('u2')).toEqual([{ id: 'de-u2' }]);
    expect(esquecerArquivos.mock.calls).toEqual([['u1']]);
    expect(await anotacoes()).toEqual([]);
  });

  it('resposta perdida e sessão recusada em outra chamada, depois de reabrir o app: guarda, e entrar de novo traz de volta', async () => {
    buscar.mockRejectedValueOnce(semRede()).mockResolvedValueOnce(recusa(401));
    await conta.excluir(senha).catch(() => undefined);
    await act(async () => { await reabrir(); });
    expect(session.isAuthenticated()).toBe(true);
    await session.renovarRecusado(jwt('u1'));
    await nadaApagado();
    buscar.mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: jwt('u1'), refreshToken: 'r2' })));
    await session.login(email, senha);
    await vi.waitFor(async () => expect(await pesos()).toEqual(['de-u1']));
  });

  it('sessão que cai durante um backup, com a exclusão sem resposta: o aviso também fala da exclusão', async () => {
    buscar.mockRejectedValueOnce(semRede()).mockResolvedValue(recusa(401));
    await conta.excluir(senha).catch(() => undefined);
    const syncNow = async () => { await session.renovarRecusado(jwt('u1')); return { status: 'auth-expired' }; };
    await act(async () => { renderer.update(<BackupSyncSection backup={{ ...backup, syncNow } as never} />); });
    await tocar('perfil.backup.sincronizarAgora');
    expect(textos()).toContain(DUVIDA);
    expect(textos()).not.toContain('perfil.backup.sessaoExpirada');
  });

  it('sessão recusada durante o próprio pedido: sem resposta, guarda; com o 204, limpa', async () => {
    let falhar!: (erro: unknown) => void;
    buscar.mockReturnValueOnce(new Promise((_, reject) => { falhar = reject; })).mockResolvedValueOnce(recusa(401));
    const pedido = conta.excluir(senha);
    await vi.waitFor(() => expect(buscar).toHaveBeenCalledTimes(1));
    await act(async () => { await session.renovarRecusado(jwt('u1')); });
    falhar(semRede());
    await expect(pedido).rejects.toThrow('Network');
    await nadaApagado();

    guardados = { email, accessToken: jwt('u1'), refreshToken: 'r3' };
    await act(async () => { await reabrir(); });
    let responder!: (resposta: Response) => void;
    buscar.mockReturnValueOnce(new Promise((resolve) => { responder = resolve; })).mockResolvedValueOnce(recusa(401));
    const outro = conta.excluir(senha);
    await vi.waitFor(() => expect(buscar).toHaveBeenCalledTimes(3));
    await act(async () => { await session.renovarRecusado(jwt('u1')); });
    responder(vazio());
    await expect(outro).resolves.toEqual({ limpezaPendente: false });
    expect(await guardadosDe('u1')).toEqual([]);
  });

  it('a intenção sai quando o servidor diz que a conta existe: senha errada ou backup que começou depois', async () => {
    buscar.mockRejectedValueOnce(semRede()).mockResolvedValueOnce(recusa(400, 'SENHA_ATUAL_INCORRETA')).mockRejectedValueOnce(semRede());
    await conta.excluir(senha).catch(() => undefined);
    await conta.excluir(senha).catch(() => undefined);
    expect(await anotacoes()).toEqual([]);

    // Um backup que já estava em curso quando a exclusão foi pedida não prova nada; o seguinte, sim.
    let responder!: () => void;
    const antigo = conta.provandoQueExiste('u1', () => new Promise<void>((resolve) => { responder = resolve; }));
    await conta.excluir(senha).catch(() => undefined);
    responder();
    await antigo;
    expect(await anotacoes()).toHaveLength(1);
    await expect(conta.provandoQueExiste('u1', async () => { throw semRede(); })).rejects.toThrow('Network');
    expect(await anotacoes()).toHaveLength(1);
    expect(await conta.provandoQueExiste('u1', async () => 'resposta')).toBe('resposta');
    expect(await anotacoes()).toEqual([]);
  });

  it('limite de tentativas não desfaz uma intenção anterior nem cria uma nova', async () => {
    buscar.mockResolvedValueOnce(recusa(429)).mockRejectedValueOnce(semRede()).mockResolvedValueOnce(recusa(429));
    await conta.excluir(senha).catch(() => undefined);
    expect(await anotacoes()).toEqual([]);
    await conta.excluir(senha).catch(() => undefined);
    await conta.excluir(senha).catch(() => undefined);
    expect(await anotacoes()).toEqual([{ conta: 'u1', email, situacao: 'pedida' }]);
  });

  it('app fechado entre a exclusão e a saída: ao abrir, encerra a sessão da conta excluída antes de limpar', async () => {
    await ajustes.setItem(CHAVE_LIMPEZA_PENDENTE, JSON.stringify([{ conta: 'u1', email }]));
    await act(async () => { await reabrir(); });
    expect(session.isAuthenticated()).toBe(false);
    expect(guardados).toBeNull();
    expect(await pesos()).toEqual([]);
    // O que for registrado agora é de ninguém, e continua no aparelho.
    await peso('sem-conta');
    await dados.acertar(null);
    expect(await pesos()).toEqual(['sem-conta']);
    expect(buscar).not.toHaveBeenCalled();
  });

  it('limpeza pendente de uma conta não encerra a sessão de outra', async () => {
    await ajustes.setItem(CHAVE_LIMPEZA_PENDENTE, JSON.stringify([{ conta: 'u0', email }]));
    await act(async () => { await reabrir(); });
    expect(session.isAuthenticated()).toBe(true);
    expect(await pesos()).toEqual(['de-u1']);
    expect(await anotacoes()).toEqual([]);
  });

  it('conta excluída em outro aparelho: o Perfil oferece apagar o guardado, e só apaga depois de confirmar', async () => {
    buscar.mockResolvedValue(recusa(401));
    await act(async () => { await session.renovarRecusado(jwt('u1')); await new Promise((resolve) => { setTimeout(resolve, 30); }); });
    expect(textos().join(' ')).toContain(`Os dados de ${email} continuam guardados neste aparelho`);
    expect(await guardadosDe('u1')).toEqual([{ id: 'de-u1' }]);
    await tocar('Apagar deste aparelho os dados dessa conta');
    await tocar('Cancelar');
    expect(await guardadosDe('u1')).toEqual([{ id: 'de-u1' }]);
    esquecerArquivos.mockImplementationOnce(() => { throw new Error('arquivo em uso'); });
    await tocar('Apagar deste aparelho os dados dessa conta');
    await tocar('Apagar agora');
    expect(alertas()).toContain('Não foi possível apagar tudo. Tente de novo.');
    // A falha não vira limpeza automática: a oferta continua, e só outro toque tenta de novo.
    await act(async () => { await conta.retomarLimpeza(); });
    expect(esquecerArquivos).toHaveBeenCalledTimes(1);
    expect(await conta.guardadas()).toHaveLength(1);
    await tocar('Apagar deste aparelho os dados dessa conta');
    await tocar('Apagar agora');
    expect(esquecerArquivos).toHaveBeenCalledTimes(2);
    expect(alertas()).not.toContain('Não foi possível apagar tudo. Tente de novo.');
    expect(await guardadosDe('u1')).toEqual([]);
    expect(await guardadosDe('u2')).toEqual([{ id: 'de-u2' }]);
    expect(await conta.guardadas()).toEqual([]);
  });

  const entrou = () => new Response(JSON.stringify({ accessToken: jwt('u1'), refreshToken: 'r2' }));
  const cair = async () => {
    buscar.mockResolvedValueOnce(recusa(401));
    await act(async () => { await session.renovarRecusado(jwt('u1')); await new Promise((resolve) => { setTimeout(resolve, 30); }); });
  };

  it('"Apagar" que sempre falha não impede entrar de novo nem apaga o que foi registrado sem conta', async () => {
    await cair();
    esquecerArquivos.mockImplementation(() => { throw new Error('arquivo em uso'); });
    expect(await conta.apagarGuardados('u1')).toBe(false);
    await peso('sem-conta');
    buscar.mockResolvedValueOnce(entrou());
    await act(async () => { await session.login(email, senha); });
    await vi.waitFor(async () => expect(await dados.dono()).toBe('u1'));
    expect(await conta.guardadas()).toEqual([]);
    await act(async () => { await reabrir(); });
    expect(session.isAuthenticated()).toBe(true);
    expect(await pesos()).toEqual(['sem-conta']);
  });

  it('entrar de novo, sem precisar de backup, tira a oferta e a dúvida da exclusão', async () => {
    buscar.mockRejectedValueOnce(semRede());
    await conta.excluir(senha).catch(() => undefined);
    await cair();
    expect(await conta.guardadas()).toHaveLength(1);
    buscar.mockResolvedValueOnce(entrou());
    await act(async () => { await session.login(email, senha); });
    expect(await conta.guardadas()).toEqual([]);
  });

  it('"Apagar" fica bloqueado enquanto há uma entrada em curso', async () => {
    await cair();
    let responder!: (resposta: Response) => void;
    buscar.mockReturnValueOnce(new Promise((resolve) => { responder = resolve; }));
    const [campoEmail, campoSenha] = renderer.root.findAllByType('TextInput');
    await act(async () => { campoEmail.props.onChangeText(email); campoSenha.props.onChangeText(senha); });
    await tocar('perfil.backup.entrar');
    expect(botao('Apagar deste aparelho os dados dessa conta')!.props.disabled).toBe(true);
    // A regra vale também para quem não passa por este botão.
    expect(await conta.apagarGuardados('u1')).toBe(false);
    expect(esquecerArquivos).not.toHaveBeenCalled();
    await act(async () => { responder(entrou()); await new Promise((resolve) => { setTimeout(resolve, 30); }); });
    expect(session.isAuthenticated()).toBe(true);
    await vi.waitFor(async () => expect(await pesos()).toEqual(['de-u1']));
  });

  it('entrada que chega no meio do "Apagar": a sessão fica, e o que está em uso não é apagado', async () => {
    await cair();
    let soltar!: () => void;
    const original = dados.esquecer.bind(dados);
    vi.spyOn(dados, 'esquecer').mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => { soltar = resolve; });
      return original(...args);
    });
    const apagar = conta.apagarGuardados('u1');
    await vi.waitFor(() => expect(soltar).toBeDefined());
    buscar.mockResolvedValueOnce(entrou());
    await act(async () => { await session.login(email, senha); });
    await vi.waitFor(async () => expect(await dados.dono()).toBe('u1'));
    soltar();
    expect(await apagar).toBe(false);
    expect(session.isAuthenticated()).toBe(true);
    expect(await pesos()).toEqual(['de-u1']);
    expect(esquecerArquivos).not.toHaveBeenCalled();
  });

  it('resposta 2xx que não é o 204 da API não confirma a exclusão', async () => {
    buscar.mockResolvedValueOnce(new Response('<html>entre na rede</html>', { status: 200 }));
    await tocar('Excluir conta');
    await digitar(senha);
    await tocar('Excluir minha conta');
    expect(alertas()).toEqual([expect.stringMatching(/pode já ter sido excluída/)]);
    expect(session.isAuthenticated()).toBe(true);
    expect(await pesos()).toEqual(['de-u1']);
    expect(esquecerArquivos).not.toHaveBeenCalled();
    expect(await anotacoes()).toEqual([{ conta: 'u1', email, situacao: 'pedida' }]);
  });

  it('quem volta a entrar e faz backup deixa de ver a oferta de apagar', async () => {
    buscar.mockResolvedValue(recusa(401));
    await act(async () => { await session.renovarRecusado(jwt('u1')); });
    expect(await conta.guardadas()).toEqual([{ conta: 'u1', email, exclusaoPedida: false }]);
    await conta.provandoQueExiste('u1', async () => undefined);
    expect(await conta.guardadas()).toEqual([]);
  });

  it('limpeza que falha no aparelho não esconde que a conta acabou, e termina na próxima abertura', async () => {
    buscar.mockResolvedValueOnce(vazio());
    esquecerArquivos.mockImplementationOnce(() => { throw new Error('arquivo em uso'); });
    await tocar('Excluir conta');
    await digitar(senha);
    await tocar('Excluir minha conta');
    expect(textos()).toContain('Conta excluída. Falta apagar os dados dela deste aparelho: feche e abra o app para terminar.');
    expect(session.isAuthenticated()).toBe(false);
    expect(JSON.parse((await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE))!)).toEqual([{ conta: 'u1', email }]);

    await conta.retomarLimpeza();
    expect(esquecerArquivos).toHaveBeenCalledTimes(2);
    expect(await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE)).toBe('');
    await conta.retomarLimpeza();
    expect(esquecerArquivos).toHaveBeenCalledTimes(2);
  });

  it('exporta: baixa o JSON e abre o compartilhar com o arquivo como veio', async () => {
    const json = '{"formato":"academia-dados-da-conta"}';
    buscar.mockResolvedValueOnce(new Response(json));
    await tocar('Exportar meus dados da nuvem');
    expect(buscar.mock.calls[0][0]).toBe('https://api.test/conta/exportacao');
    expect(buscar.mock.calls[0][1]?.method).toBeUndefined();
    expect(compartilhar.mock.calls).toEqual([['academia-dados-da-nuvem-2026-12-31.json', json, 'Meus dados da nuvem']]);
    expect(alertas()).toEqual([]);
  });

  it('exporta: cada falha diz o que houve, e a do aparelho não culpa o servidor', async () => {
    buscar.mockResolvedValueOnce(recusa(429)).mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(new Response('{}'));
    compartilhar.mockRejectedValueOnce(new Error('indisponível'));
    for (const mensagem of [/dez minutos/, /Sem resposta do servidor\. Confira/, /abrir o compartilhamento/]) {
      await tocar('Exportar meus dados da nuvem');
      expect(alertas()).toEqual([expect.stringMatching(mensagem)]);
    }
  });

  it('exporta: resposta que chega depois de a conta do aparelho mudar é descartada', async () => {
    let responder!: (resposta: Response) => void;
    buscar.mockReturnValueOnce(new Promise((resolve) => { responder = resolve; }));
    const pedido = conta.baixarDados();
    await vi.waitFor(() => expect(buscar).toHaveBeenCalled());
    await act(async () => { await session.logout(false); });
    responder(new Response('{}'));
    await expect(pedido).rejects.toThrow('Not authenticated');
  });

  it('sem sessão não há o que excluir', async () => {
    await act(async () => { await session.logout(false); });
    await expect(conta.excluir(senha)).rejects.toThrow('Not authenticated');
    expect(buscar).not.toHaveBeenCalled();
    expect(botao('Excluir conta')).toBeUndefined();
  });

  it('em inglês', async () => {
    nativo.locale = 'en-US';
    await act(async () => { renderer.update(<BackupSyncSection backup={{ ...backup } as never} />); });
    expect(botao('Export my cloud data')).toBeDefined();
    await tocar('Delete account');
    expect(botao('Delete my account')).toBeDefined();
  });
});
