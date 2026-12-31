import type { Avaliacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';

import { AvaliacoesVinculo } from './AvaliacoesVinculo';
import { avaliacaoText } from './translations';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const app = vi.hoisted(() => ({ ouvintes: new Set<(estado: string) => void>() }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'), Modal: host('Modal'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
  AppState: { addEventListener: (_: string, ouvinte: (estado: string) => void) => {
    app.ouvintes.add(ouvinte);
    return { remove: () => app.ouvintes.delete(ouvinte) };
  } },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const texto = avaliacaoText['pt-BR'];
const rascunho: Avaliacao = {
  id: 'av-1', vinculoId: 'v-1', data: '2026-12-20', publicadaEm: null, revisao: 1, fotos: [], objetivos: 'Inicial', versaoDoRascunho: 3,
};
const item = `${texto.rascunho} · 20/12/2026`;

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

const botao = (rotulo: string) => renderer!.root.findAllByType('Pressable')
  .find((no) => no.findAllByType('Text').some((t) => t.props.children === rotulo));
const tocar = async (rotulo: string) => {
  expect(botao(rotulo), rotulo).toBeDefined();
  await act(async () => { botao(rotulo)!.props.onPress(); });
};
const objetivos = () => renderer!.root.findAllByType('TextInput').find((no) => no.props.accessibilityLabel === texto.objetivos)!;

async function abrir(api: Partial<Record<keyof AvaliacoesClient, unknown>>) {
  const registro = { id: 'v-1', papel: 'personal' } as RegistroVinculoAcompanhamento;
  await act(async () => {
    renderer = TestRenderer.create(<AvaliacoesVinculo api={api as unknown as AvaliacoesClient} vinculoId={registro.id} papel="personal" />);
  });
  await tocar(texto.avaliacoes);
  await tocar(item);
}

describe('lista de avaliações com versão do rascunho', () => {
  it('não deixa fechar as avaliações enquanto falta escolher entre o digitado e o do servidor', async () => {
    const doOutro = { ...rascunho, objetivos: 'Do outro aparelho', versaoDoRascunho: 4 };
    await abrir({
      listar: vi.fn().mockResolvedValueOnce([rascunho]).mockResolvedValue([doOutro]),
      salvar: vi.fn().mockRejectedValue(new AvaliacoesApiError(409)),
    });
    await tocar(texto.salvar);
    expect(botao(texto.fechar)!.props.disabled).toBe(true);
    await tocar(texto.manterServidor);
    expect(botao(texto.fechar)!.props.disabled).toBe(false);
  });

  it('uma lista pedida antes do salvamento não traz de volta a versão anterior', async () => {
    const api = {
      listar: vi.fn().mockResolvedValue([rascunho]),
      salvar: vi.fn().mockResolvedValue({ ...rascunho, objetivos: 'Salvo aqui', versaoDoRascunho: 4 }),
    };
    await abrir(api);
    await tocar(texto.salvar);
    await act(async () => { app.ouvintes.forEach((ouvinte) => ouvinte('active')); });
    await tocar(texto.voltar);
    await tocar(item);
    expect(objetivos().props.value).toBe('Salvo aqui');
    await tocar(texto.salvar);
    expect(api.salvar.mock.calls[1][2].versaoDoRascunho).toBe(4);
  });

  it('ao sair depois de um salvamento que falhou, pede a lista de novo', async () => {
    const gravado = { ...rascunho, objetivos: 'Gravado sem resposta', versaoDoRascunho: 4 };
    const api = {
      listar: vi.fn().mockResolvedValueOnce([rascunho]).mockResolvedValue([gravado]),
      salvar: vi.fn().mockRejectedValue(new Error('rede')),
    };
    await abrir(api);
    await tocar(texto.salvar);
    await tocar(texto.voltar);
    expect(api.listar).toHaveBeenCalledTimes(2);
    await tocar(item);
    expect(objetivos().props.value).toBe('Gravado sem resposta');
  });
});
