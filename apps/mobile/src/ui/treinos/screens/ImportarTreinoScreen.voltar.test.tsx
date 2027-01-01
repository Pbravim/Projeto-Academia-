import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { ImportarTreinoScreen } from './ImportarTreinoScreen';

/** Sair da importação com algo em andamento pede confirmação, pelo botão e pelo voltar do Android. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'), TextInput: host('TextInput'),
  View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../components/EscolherExercicioModal', () => ({ EscolherExercicioModal: () => null }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

type Props = Parameters<typeof ImportarTreinoScreen>[0];
let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const onCancelar = vi.fn();
const montar = async (over: Partial<Props> = {}) => {
  const props = {
    texto: '', etapa: 'entrada', itens: [], catalogo: [], errorMessage: null, isAnalisando: false, isSalvando: false,
    podeSalvar: false, onChangeTexto: vi.fn(), escolherArquivo: vi.fn(), analisar: vi.fn(), resolverItem: vi.fn(),
    criarCustom: vi.fn(), salvar: vi.fn(), onCancelar, ...over,
  } as Props;
  await act(async () => {
    r = TestRenderer.create(createElement(VoltarContext.Provider, { value: pilha }, createElement(ImportarTreinoScreen, props)));
  });
};
const dialogos = () => r.root.findAll((n) => n.type === ('ConfirmDialog' as never));
const sair = {
  sistema: () => act(async () => { expect(pilha.fecharTopo()).toBe(true); }),
  botão: () => act(async () => { r.root.findAll((n) => n.type === ('Pressable' as never))[0].props.onPress(); }),
};

beforeEach(() => {
  pilha = criarPilhaDeVoltar();
  onCancelar.mockClear();
});

describe.each(['sistema', 'botão'] as const)('ImportarTreinoScreen — sair pelo %s', (via) => {
  it('sem nada digitado, sai direto', async () => {
    await montar();
    await sair[via]();
    expect(onCancelar).toHaveBeenCalledTimes(1);
  });

  it.each([['na revisão', { etapa: 'revisao' }], ['com texto colado', { texto: '{"a":1}' }]] as const)(
    '%s, só sai depois de confirmar', async (_nome, over) => {
      await montar(over);
      await sair[via]();
      expect(onCancelar).not.toHaveBeenCalled();

      await act(async () => { dialogos()[0].props.onCancel(); });
      expect(dialogos()).toHaveLength(0);
      expect(onCancelar).not.toHaveBeenCalled();

      await sair[via]();
      await act(async () => { dialogos()[0].props.onConfirm(); });
      expect(onCancelar).toHaveBeenCalledTimes(1);
    },
  );

  it('enquanto salva, não sai nem pergunta', async () => {
    await montar({ etapa: 'revisao', isSalvando: true });
    await sair[via]();
    expect(onCancelar).not.toHaveBeenCalled();
    expect(dialogos()).toHaveLength(0);
  });
});
