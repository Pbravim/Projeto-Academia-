import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversaAcompanhamento } from './ConversaAcompanhamento';
import { chatText } from './translations';
import type { ChatClient } from './useConversaAcompanhamento';

/** No Android de borda a borda a janela não encolhe com o teclado: o campo só sobe se a tela pedir. */

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const plataforma = vi.hoisted(() => ({ OS: 'android' }));
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: plataforma,
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'), FlatList: host('FlatList'),
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const api = {
  habilitarNotificacoes: async () => false,
  consultar: async () => ({ estado: 'ativo', podeEnviar: true, mensagens: [], anterior: null }),
} as unknown as ChatClient;

let r: ReactTestRenderer;
beforeEach(() => { plataforma.OS = 'android'; });
async function abrir() {
  await act(async () => {
    r = TestRenderer.create(<ConversaAcompanhamento api={api} id="v1" papel="aluno" nome="Ana" historico={false} />);
  });
  await act(async () => { r.root.find((n) => n.type === ('Pressable' as never)).props.onPress(); });
}

describe('ConversaAcompanhamento — teclado e tema', () => {
  it.each(['android', 'ios'])('no %s a tela abre espaço para o teclado, com o campo de mensagem dentro dela', async (os) => {
    plataforma.OS = os;
    await abrir();
    const area = r.root.find((n) => n.type === ('KeyboardAvoidingView' as never));
    expect(area.props.behavior).toBe('padding');
    expect(area.findAll((n) => n.type === ('TextInput' as never))).toHaveLength(1);
  });

  it('o aviso de notificações usa cor do tema', async () => {
    await abrir();
    const aviso = r.root.find((n) => n.type === ('Text' as never) && n.props.children === chatText['pt-BR'].notificacoesDesativadas);
    expect(aviso.props.style.color).toBe('textMeta');
  });
});
