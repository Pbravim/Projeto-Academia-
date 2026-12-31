import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { codigosDaAba } from './codigosDaAba';
import { EntrarNaContaParaCodigo } from './EntrarNaContaParaCodigo';
import type { CodigosTreinoDaTela } from './tipos';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const nativo = vi.hoisted(() => ({
  share: vi.fn(async () => ({})),
  conta: { ready: true, authenticated: false },
}));

vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'),
  ScrollView: host('ScrollView'), Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
  Share: { share: nativo.share },
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, opcoes?: Record<string, unknown>) => (opcoes ? `${key} ${JSON.stringify(opcoes)}` : key),
  useLocale: () => 'pt-BR',
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../perfil/hooks/useBackupSync', () => ({ useBackupSync: () => nativo.conta }));
vi.mock('../../perfil/components/ContaAccessForm', () => ({ ContaAccessForm: host('ContaAccessForm') }));

const item = { codigo: 'ABCDEF23', nome: 'Peito', criadoEm: '2026-12-31T12:00:00Z', expiraEm: '2027-01-30T12:00:00Z' };

function montar(contaId: string | null) {
  const codigos = {
    gerar: vi.fn().mockResolvedValue(item),
    listar: vi.fn().mockResolvedValue([]),
    cancelar: vi.fn().mockResolvedValue(undefined),
    buscar: vi.fn().mockResolvedValue('{}'),
  };
  const deps: CodigosTreinoDaTela = {
    codigos, contaAtual: () => contaId, aoMudarConta: () => () => {}, entrada: createElement('Entrada'),
  };
  return { codigos, aba: codigosDaAba(deps) };
}

async function render(el: ReactNode): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<>{el}</>); });
  return renderer;
}

const textos = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Text').map((n) => String(n.props.children));
const botao = (r: ReactTestRenderer, rotulo: string): ReactTestInstance =>
  r.root.find((n) => n.type === 'Pressable' && n.findAll((f) => f.type === 'Text' && f.props.children === rotulo).length > 0);
const tocar = async (r: ReactTestRenderer, rotulo: string) => { await act(async () => { botao(r, rotulo).props.onPress(); }); };

beforeEach(() => { vi.clearAllMocks(); });

describe('compartilhar por código', () => {
  it('não é oferecido sem conta', async () => {
    const r = await render(montar(null).aba.compartilhar('t1'));
    expect(textos(r)).toEqual([]);
  });

  it('gera, mostra XXXX-XXXX, envia código e link, e cancela com confirmação', async () => {
    const { aba, codigos } = montar('c1');
    const r = await render(aba.compartilhar('t1'));
    await tocar(r, 'treinos.codigo.compartilhar');
    expect(textos(r)).toContain('treinos.codigo.copia');
    expect(textos(r)).toContain('treinos.codigo.semCodigos');
    expect(codigos.gerar).not.toHaveBeenCalled();

    await tocar(r, 'treinos.codigo.gerar');
    expect(textos(r)).toContain('ABCD-EF23');
    expect(textos(r)).toContain('academia://treino#codigo=ABCDEF23');

    await act(async () => {
      r.root.findAll((n) => n.type === 'Pressable' && n.findAll((f) => f.type === 'Text' && f.props.children === 'treinos.codigo.enviar').length > 0)[0]!
        .props.onPress();
    });
    expect(nativo.share).toHaveBeenCalledWith({ message: expect.stringContaining('academia://treino#codigo=ABCDEF23') });

    await tocar(r, 'treinos.codigo.cancelar');
    const dialogo = () => r.root.find((n) => n.type === 'ConfirmDialog');
    expect(codigos.cancelar).not.toHaveBeenCalled();
    await act(async () => { dialogo().props.onCancel(); });
    await tocar(r, 'treinos.codigo.cancelar');
    await act(async () => { dialogo().props.onConfirm(); });
    expect(codigos.cancelar).toHaveBeenCalledWith('ABCDEF23');

    await tocar(r, 'common.backArrow');
    expect(r.root.findAll((n) => n.type === 'Modal')).toHaveLength(0);
  });
});

describe('campo "Tenho um código"', () => {
  it('sem conta mostra a mensagem e o acesso, com o campo preenchido', async () => {
    const r = await render(montar(null).aba.campo(vi.fn(), 'ABCDEF23'));
    expect(r.root.find((n) => n.type === 'TextInput').props.value).toBe('ABCD-EF23');
    expect(textos(r)).toContain('treinos.codigo.erros.sem_conta');
    expect(r.root.findAll((n) => n.type === 'Entrada')).toHaveLength(1);
  });

  it('busca o que foi digitado', async () => {
    const { aba, codigos } = montar('c1');
    const onDocumento = vi.fn();
    const r = await render(aba.campo(onDocumento));
    const campo = () => r.root.find((n) => n.type === 'TextInput');
    await act(async () => { campo().props.onChangeText('abcdef23'); });
    await tocar(r, 'treinos.codigo.buscar');
    await act(async () => { campo().props.onSubmitEditing(); });
    expect(codigos.buscar).toHaveBeenCalledWith('abcdef23');
    expect(onDocumento).toHaveBeenCalledWith('{}');
  });

  it('o acesso à conta some depois de conectado', async () => {
    const backup = {} as never;
    nativo.conta.authenticated = false;
    expect((await render(<EntrarNaContaParaCodigo backup={backup} />)).root.findAll((n) => n.type === 'ContaAccessForm')).toHaveLength(1);
    nativo.conta.authenticated = true;
    expect((await render(<EntrarNaContaParaCodigo backup={backup} />)).root.findAll((n) => n.type === 'ContaAccessForm')).toHaveLength(0);
  });
});
