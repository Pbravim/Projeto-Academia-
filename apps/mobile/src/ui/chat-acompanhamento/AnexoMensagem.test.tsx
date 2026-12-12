import type { MensagemAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConversaIndisponivelError } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';

import { AnexoMensagem } from './AnexoMensagem';
import type { ChatClient } from './useConversaAcompanhamento';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Image: host('Image'), Modal: host('Modal'),
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const mensagem = {
  id: 'm-foto', autor: 'personal', texto: 'Foto', enviadaEm: '2026-12-10T12:00:00Z', removidaEm: null,
  anexo: { tipo: 'image/jpeg', tamanho: 2_000_000 },
} as MensagemAcompanhamento & { anexo: NonNullable<MensagemAcompanhamento['anexo']> };
let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((text) => text.props.children === label),
  );
}
async function tocar(label: string) {
  await act(async () => { botao(label)!.props.onPress(); await Promise.resolve(); await Promise.resolve(); });
}

function cliente(abrirAnexo: ChatClient['abrirAnexo']) {
  const apagar = vi.fn();
  const api = {
    abrirAnexo,
    anexosLocais: { abrirTemporario: vi.fn(() => ({ uri: 'cache://foto.jpg', apagar })), compartilharPdf: vi.fn() },
  } as unknown as ChatClient;
  return { api, apagar };
}

async function montar(api: ChatClient, aoPerderAcesso = vi.fn()) {
  await act(async () => {
    renderer = TestRenderer.create(<AnexoMensagem api={api} id="vinculo-1" papel="aluno" mensagem={mensagem} aoPerderAcesso={aoPerderAcesso} />);
  });
  return aoPerderAcesso;
}

describe('AnexoMensagem: foto', () => {
  it('mostra o erro de abertura e abre ao tentar de novo', async () => {
    const abrirAnexo = vi.fn()
      .mockRejectedValueOnce(new Error('rede'))
      .mockResolvedValueOnce({ tipo: 'image/jpeg', bytes: new Uint8Array([1]) });
    const { api, apagar } = cliente(abrirAnexo);
    const aoPerderAcesso = await montar(api);

    await tocar('Abrir foto');
    expect(botao('Tentar abrir novamente')).toBeDefined();
    expect(aoPerderAcesso).not.toHaveBeenCalled();

    await tocar('Tentar abrir novamente');
    expect(abrirAnexo).toHaveBeenCalledTimes(2);
    expect(renderer!.root.findByType('Image').props.source).toEqual({ uri: 'cache://foto.jpg' });

    await tocar('Fechar foto');
    expect(renderer!.root.findAllByType('Modal')).toHaveLength(0);
    expect(apagar).toHaveBeenCalledTimes(1);
  });

  it('fecha o visualizador e avisa a perda de acesso', async () => {
    const { api } = cliente(vi.fn().mockRejectedValue(new ConversaIndisponivelError()));
    const aoPerderAcesso = await montar(api);
    await tocar('Abrir foto');
    expect(aoPerderAcesso).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findAllByType('Modal')).toHaveLength(0);
  });

  it('ignora a falha que chega depois do fechamento', async () => {
    let falhar!: (erro: Error) => void;
    const { api } = cliente(vi.fn(() => new Promise((_, reject) => { falhar = reject; })) as unknown as ChatClient['abrirAnexo']);
    const aoPerderAcesso = await montar(api);
    await tocar('Abrir foto');
    await tocar('Fechar foto');
    await act(async () => { falhar(new ConversaIndisponivelError()); await Promise.resolve(); });
    expect(aoPerderAcesso).not.toHaveBeenCalled();
  });
});
