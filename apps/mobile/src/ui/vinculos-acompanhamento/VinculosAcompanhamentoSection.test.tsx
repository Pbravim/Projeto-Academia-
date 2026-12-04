import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
  TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: platform, AccessibilityInfo: { announceForAccessibility: announce },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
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

async function render(fetchFn: typeof fetch) {
  const vinculos = new VinculoAcompanhamentoApi(baseUrl, async () => 'token-de-teste', fetchFn);
  const backup = {
    vinculos,
    emailVerification: {
      status: vi.fn().mockResolvedValue({ email: conta.email, state: 'unverified', retryAt: null }),
      request: vi.fn(), confirm: vi.fn(),
    },
    session: {} as never, syncNow: vi.fn(), restore: vi.fn(),
  };
  await act(async () => { renderer = TestRenderer.create(<BackupSyncSection backup={backup} />); });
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
});
