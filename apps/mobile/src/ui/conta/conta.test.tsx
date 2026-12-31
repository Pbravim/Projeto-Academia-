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
