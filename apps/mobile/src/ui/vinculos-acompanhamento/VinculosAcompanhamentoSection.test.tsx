import type { RegistroVinculoAcompanhamento, ResumoDoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { BackupSyncSection } from '../perfil/components/BackupSyncSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const announce = vi.hoisted(() => vi.fn());
const locale = vi.hoisted(() => ({ value: 'pt-BR' }));
const conta = vi.hoisted(() => ({ authenticated: true, email: 'aluna@example.test' }));
const platform = vi.hoisted(() => ({ OS: 'ios' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: platform, AccessibilityInfo: { announceForAccessibility: announce },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-network', () => ({ getNetworkStateAsync: vi.fn(), addNetworkStateListener: vi.fn() }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => locale.value }));
vi.mock('../perfil/hooks/useBackupSync', () => ({ useBackupSync: () => conta }));

const baseUrl = 'https://academia.example.test/api/v1';
const ativo: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Ana Personal', papel: 'aluno', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const encerrado: RegistroVinculoAcompanhamento = {
  ...ativo, estado: 'encerrado', encerradoEm: '2026-11-27T14:00:00Z', encerradoPor: 'aluno',
};
const outro: RegistroVinculoAcompanhamento = {
  ...ativo, id: 'vinculo-2', nome: 'Beto Aluno', papel: 'personal',
};

function resposta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

let renderer: ReactTestRenderer | undefined;

async function render(fetchFn: typeof fetch, token = 'token-de-teste') {
  const getToken = async () => token;
  const vinculos = new VinculoAcompanhamentoApi(baseUrl, getToken, fetchFn);
  const backup = {
    vinculos: { consultar: vinculos.consultar.bind(vinculos), encerrar: vinculos.encerrar.bind(vinculos) },
    prescricoes: new PrescricoesApi(baseUrl, getToken, fetchFn),
    emailVerification: {
      status: vi.fn().mockResolvedValue({ email: conta.email, state: 'unverified', retryAt: null }),
      request: vi.fn(), confirm: vi.fn(),
    },
    session: {} as never, syncNow: vi.fn(), restore: vi.fn(),
  };
  await act(async () => {
    const screen = <BackupSyncSection backup={backup} />;
    if (renderer) renderer.update(screen);
    else renderer = TestRenderer.create(screen);
  });
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((text) => text.props.children === label),
  );
}

async function tocar(label: string) {
  const node = botao(label);
  expect(node).toBeDefined();
  await act(async () => { node!.props.onPress(); });
}

function texto() {
  return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children);
}

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  locale.value = 'pt-BR';
  conta.authenticated = true;
  conta.email = 'aluna@example.test';
  announce.mockClear();
});

describe('Vínculos de acompanhamento no Perfil', () => {
  it('consulta os dois papéis, confirma o vínculo selecionado e mantém o outro ativo', async () => {
    let concluir!: (value: Response) => void;
    const envio = new Promise<Response>((resolve) => { concluir = resolve; });
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([ativo]))
      .mockResolvedValueOnce(resposta([outro]))
      .mockReturnValueOnce(envio);
    await render(fetchFn);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(botao('Consultar vínculos')?.props.accessibilityState).toEqual({ expanded: false });
    await tocar('Consultar vínculos');
    expect(fetchFn.mock.calls).toEqual(['aluno', 'personal'].map((papel) => [
      `${baseUrl}/vinculos-acompanhamento/${papel}`, { method: 'GET', headers: { Authorization: 'Bearer token-de-teste' } },
    ]));
    expect(texto()).toEqual(expect.arrayContaining(['Como aluno', 'Ana Personal', 'Como personal', 'Beto Aluno']));
    await tocar('Encerrar vínculo · Ana Personal');
    expect(texto()).toContainEqual(expect.stringContaining('Você mantém os dados que já recebeu'));
    await tocar('Manter vínculo');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await tocar('Encerrar vínculo · Ana Personal');
    await tocar('Confirmar encerramento');
    expect(botao('Confirmar encerramento')?.props.disabled).toBe(true);
    expect(botao('Atualizar vínculos')?.props.disabled).toBe(true);
    expect(texto()).toContain('Encerrando vínculo…');
    expect(fetchFn).toHaveBeenLastCalledWith(`${baseUrl}/vinculos-acompanhamento/aluno/${ativo.id}/encerrar`, {
      method: 'POST', headers: { Authorization: 'Bearer token-de-teste' },
    });
    await act(async () => { concluir(resposta(encerrado)); });
    expect(announce).toHaveBeenCalledWith('Vínculo encerrado');
    expect(texto()).toEqual(expect.arrayContaining(['Vínculo encerrado', 'Encerrado pelo aluno', 'Vínculo ativo']));
    expect(botao('Encerrar vínculo · Ana Personal')).toBeUndefined();
    expect(botao('Encerrar vínculo · Beto Aluno')).toBeDefined();
  });

  it('oferece nova tentativa em inglês após falhas de consulta e de encerramento', async () => {
    locale.value = 'en-US';
    const concluido = { ...outro, estado: 'encerrado', encerradoPor: 'personal', encerradoEm: encerrado.encerradoEm };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta({}, 401))
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta([outro]))
      .mockResolvedValueOnce(resposta({}, 503))
      .mockResolvedValueOnce(resposta(concluido));
    await render(fetchFn);
    await tocar('View coaching relationships');
    expect(texto()).toContain('Could not load coaching relationships. Check your connection.');
    await tocar('Refresh coaching relationships');
    await tocar('End relationship · Beto Aluno');
    expect(texto()).toContainEqual(expect.stringContaining('The student keeps the data they already received'));
    await tocar('Confirm end of relationship');
    expect(texto()).toContain('Could not confirm that the relationship ended. Try again.');
    await tocar('Confirm end of relationship');
    expect(texto()).toContain('Ended by the trainer');
  });

  it('informa lista vazia e oferece nova consulta ao reabrir', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => resposta([]));
    await render(fetchFn);
    await tocar('Consultar vínculos');
    expect(texto()).toContain('Nenhum vínculo de acompanhamento.');
    await tocar('Ocultar vínculos');
    expect(texto()).not.toContain('Nenhum vínculo de acompanhamento.');
    await tocar('Consultar vínculos');
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('exige conta conectada para exibir a consulta', async () => {
    conta.authenticated = false;
    const fetchFn = vi.fn<typeof fetch>();
    await render(fetchFn);
    expect(botao('Consultar vínculos')).toBeUndefined();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('consulta o resumo do vínculo profissional e distingue carregamento, falha, ausência e histórico', async () => {
    let concluir!: (value: Response) => void;
    const consulta = new Promise<Response>((resolve) => { concluir = resolve; });
    const semSessoes: ResumoDoAcompanhamento = {
      treinosPrevistos: null, treinosRealizados: 0, ultimaSessao: null, evolucao: [],
    };
    const ultimaSessao = { id: 'sessao-2', nomeFicha: 'Força A', concluidaEm: '2026-11-26T14:00:00Z' };
    const comSessoes: ResumoDoAcompanhamento = {
      treinosPrevistos: 3, treinosRealizados: 2, ultimaSessao, evolucao: [{
        exercicioId: 'supino', nome: 'Supino', cargas: [
          { sessaoId: 'sessao-1', concluidaEm: '2026-11-24T14:00:00Z', cargaMaximaKg: 35 },
          { sessaoId: ultimaSessao.id, concluidaEm: ultimaSessao.concluidaEm, cargaMaximaKg: 42.5 },
        ],
      }],
    };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([ativo]))
      .mockResolvedValueOnce(resposta([outro, { ...encerrado, papel: 'personal', id: 'encerrado', nome: 'Caio Aluno' }]))
      .mockReturnValueOnce(consulta)
      .mockResolvedValueOnce(resposta(semSessoes))
      .mockResolvedValueOnce(resposta(comSessoes))
      .mockResolvedValueOnce(resposta({}, 404));

    await render(fetchFn);
    await tocar('Consultar vínculos');
    expect(botao('Ver resumo do acompanhamento · Ana Personal')).toBeUndefined();
    expect(botao('Ver resumo do acompanhamento · Caio Aluno')).toBeUndefined();
    await tocar('Ver resumo do acompanhamento · Beto Aluno');
    expect(fetchFn).toHaveBeenLastCalledWith(`${baseUrl}/prescricoes/vinculos/${outro.id}/resumo`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token-de-teste' } }));
    expect(texto()).toContain('Carregando…');
    const vazio = 'Nenhuma sessão concluída sincronizada.';
    expect(texto()).not.toContain(vazio);
    await act(async () => { concluir(resposta({}, 503)); });
    const falha = 'Não foi possível consultar o resumo. Confira a conexão e se o vínculo continua ativo.';
    expect(texto()).toContain(falha);
    expect(texto()).not.toContain(vazio);

    await tocar('Tentar novamente');
    expect(texto()).toEqual(expect.arrayContaining([vazio, 'Nenhuma proposta semanal enviada.', '0']));
    await tocar('Atualizar resumo');
    expect(texto()).toEqual(expect.arrayContaining([
      'Treinos previstos na última proposta', '3', 'Treinos realizados no vínculo', '2', 'Última sessão concluída',
      'Força A', 'Supino', expect.stringContaining('35 kg'), expect.stringContaining('42,5 kg'),
    ]));
    expect(texto()).not.toContain(vazio);

    await tocar('Atualizar resumo');
    expect(texto()).toContain(falha);
    expect(texto()).not.toContain('Força A');
    expect(texto()).not.toContain('Supino');
  });

  it('remove a consulta após encerrar o vínculo profissional', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta([outro]))
      .mockResolvedValueOnce(resposta({ ...encerrado, id: outro.id, papel: 'personal', encerradoPor: 'personal' }));
    await render(fetchFn);
    await tocar('Consultar vínculos');
    const resumo = 'Ver resumo do acompanhamento · Beto Aluno';
    expect(botao(resumo)).toBeDefined();
    await tocar('Encerrar vínculo · Beto Aluno');
    await tocar('Confirmar encerramento');
    expect(botao(resumo)).toBeUndefined();
    expect(texto()).toContain('Vínculo encerrado');
  });

  it('fecha o resumo anterior ao trocar de personal mesmo que o aluno tenha o mesmo nome', async () => {
    const vinculoSegundo = { ...outro, id: 'vinculo-do-segundo-personal' };
    const resultado = (nomeFicha: string): ResumoDoAcompanhamento => ({
      treinosPrevistos: 1, treinosRealizados: 1, evolucao: [],
      ultimaSessao: { id: nomeFicha, nomeFicha, concluidaEm: '2026-11-26T14:00:00Z' },
    });
    const primeiro = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta([outro]))
      .mockResolvedValueOnce(resposta(resultado('Ficha do primeiro')));
    const segundo = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta([vinculoSegundo]))
      .mockResolvedValueOnce(resposta(resultado('Ficha do segundo')));

    const acao = 'Ver resumo do acompanhamento · Beto Aluno';
    await render(primeiro);
    await tocar('Consultar vínculos');
    await tocar(acao);
    expect(texto()).toContain('Ficha do primeiro');

    conta.email = 'segundo@example.test';
    await render(segundo, 'token-do-segundo');
    expect(texto()).not.toContain('Ficha do primeiro');
    expect(segundo).not.toHaveBeenCalled();
    await tocar('Consultar vínculos');
    await tocar(acao);
    expect(segundo).toHaveBeenLastCalledWith(`${baseUrl}/prescricoes/vinculos/${vinculoSegundo.id}/resumo`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token-do-segundo' } }));
    expect(texto()).toContain('Ficha do segundo');
    expect(texto()).not.toContain('Ficha do primeiro');
  });
});
