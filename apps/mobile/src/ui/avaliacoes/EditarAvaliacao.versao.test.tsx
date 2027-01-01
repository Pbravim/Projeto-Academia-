import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';

import { EditarAvaliacao } from './EditarAvaliacao';
import { avaliacaoText } from './translations';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
}));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const texto = avaliacaoText['pt-BR'];
const base: Avaliacao = {
  id: 'av-1', vinculoId: 'v-1', data: '2026-12-20', publicadaEm: null, revisao: 1, fotos: [], objetivos: 'Inicial',
  versaoDoRascunho: 3,
};
const doOutro: Avaliacao = { ...base, objetivos: 'Do outro aparelho', versaoDoRascunho: 4 };
const conflito = () => new AvaliacoesApiError(409);

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

async function montar(api: Partial<Record<keyof AvaliacoesClient, unknown>>, avaliacao: Avaliacao | null = base) {
  const callbacks = { onSalvar: vi.fn(), onPublicar: vi.fn(), onVoltar: vi.fn() };
  await act(async () => {
    renderer = TestRenderer.create(<EditarAvaliacao vinculoId="v-1" api={api as unknown as AvaliacoesClient}
      avaliacao={avaliacao ?? undefined} {...callbacks} />);
  });
  return callbacks;
}

const botao = (rotulo: string) => renderer!.root.findAllByType('Pressable')
  .find((no) => no.findAllByType('Text').some((t) => t.props.children === rotulo));
const tocar = async (rotulo: string) => {
  expect(botao(rotulo), rotulo).toBeDefined();
  await act(async () => { botao(rotulo)!.props.onPress(); });
};
const textos = () => renderer!.root.findAllByType('Text').map((no) => no.props.children).flat();
const objetivos = () => renderer!.root.findAllByType('TextInput').find((no) => no.props.accessibilityLabel === texto.objetivos)!;
const digitar = (valor: string) => act(async () => { objetivos().props.onChangeText(valor); });
const publicar = async () => { await tocar(texto.publicar); await tocar(texto.confirma); };

describe('versão do rascunho no editor do aparelho', () => {
  it('salva com a versão carregada, depois com a devolvida, e publica com a última', async () => {
    const api = {
      salvar: vi.fn()
        .mockResolvedValueOnce({ ...base, objetivos: 'A', versaoDoRascunho: 4 })
        .mockResolvedValueOnce({ ...base, objetivos: 'B', versaoDoRascunho: 5 }),
      publicar: vi.fn().mockResolvedValue({ ...base, publicadaEm: '2026-12-20T10:00:00Z' }),
    };
    const { onPublicar } = await montar(api);
    await digitar('A');
    await tocar(texto.salvar);
    await digitar('B');
    await tocar(texto.salvar);
    await publicar();

    expect(api.salvar.mock.calls.map((chamada) => chamada[2].versaoDoRascunho)).toEqual([3, 4]);
    expect(api.publicar).toHaveBeenCalledWith('v-1', 'av-1', 5);
    expect(onPublicar).toHaveBeenCalled();
  });

  it('sem versão dada pelo servidor, não manda nenhuma', async () => {
    const { versaoDoRascunho: _fora, ...antiga } = base;
    const api = { salvar: vi.fn().mockResolvedValue(antiga), publicar: vi.fn().mockResolvedValue(antiga) };
    await montar(api, antiga);
    await tocar(texto.salvar);
    await publicar();

    expect(api.salvar.mock.calls[0][2]).not.toHaveProperty('versaoDoRascunho');
    expect(api.publicar.mock.calls[0]).toEqual(['v-1', 'av-1']);
  });

  async function conflitoAoSalvar() {
    const api = {
      salvar: vi.fn().mockRejectedValueOnce(conflito()).mockResolvedValue({ ...base, versaoDoRascunho: 5 }),
      listar: vi.fn().mockResolvedValue([doOutro]),
    };
    const callbacks = await montar(api);
    await digitar('Digitado aqui');
    await tocar(texto.salvar);
    expect(textos()).toContain(texto.rascunhoMudou);
    expect(objetivos().props.value).toBe('Do outro aparelho');
    expect(botao(texto.salvar)).toBeUndefined();
    expect(botao(texto.voltar)!.props.disabled).toBe(true);
    expect(callbacks.onSalvar).toHaveBeenCalledWith(doOutro);
    return api;
  }

  it('conflito ao salvar: reaplicar o digitado salva sobre a versão do servidor', async () => {
    const api = await conflitoAoSalvar();
    await tocar(texto.reaplicar);
    expect(objetivos().props.value).toBe('Digitado aqui');
    expect(botao(texto.publicar)).toBeUndefined();
    await tocar(texto.salvar);
    expect(api.salvar).toHaveBeenLastCalledWith('v-1', 'av-1', { data: '2026-12-20', objetivos: 'Digitado aqui', versaoDoRascunho: 4 });
  });

  it('conflito ao salvar: ficar com a do servidor mantém o que veio de lá', async () => {
    const api = await conflitoAoSalvar();
    await tocar(texto.manterServidor);
    expect(objetivos().props.value).toBe('Do outro aparelho');
    expect(textos()).not.toContain(texto.rascunhoMudou);
    expect(botao(texto.publicar)).toBeDefined();
    expect(api.salvar).toHaveBeenCalledTimes(1);
  });

  it.each([['reaplicar', 'Inicial'], ['manterServidor', 'Do outro aparelho']] as const)(
    'conflito ao publicar: %s', async (escolha, esperado) => {
      const api = { publicar: vi.fn().mockRejectedValue(conflito()), listar: vi.fn().mockResolvedValue([doOutro]) };
      const { onPublicar } = await montar(api);
      await publicar();
      expect(textos()).toContain(texto.rascunhoMudou);
      await tocar(texto[escolha]);
      expect(objetivos().props.value).toBe(esperado);
      expect(onPublicar).not.toHaveBeenCalled();
    });

  it('salvo de novo sem mudar o conteúdo: salvar segue, publicar pede outra vez', async () => {
    const api = {
      publicar: vi.fn().mockRejectedValueOnce(conflito()).mockResolvedValue(base),
      listar: vi.fn()
        .mockResolvedValueOnce([{ ...base, versaoDoRascunho: 4 }])
        .mockResolvedValueOnce([{ ...base, versaoDoRascunho: 5 }]),
      salvar: vi.fn().mockRejectedValueOnce(conflito()).mockResolvedValue({ ...base, versaoDoRascunho: 6 }),
    };
    await montar(api);
    await publicar();
    expect(textos()).toContain(texto.erroRascunhoResalvo);

    await tocar(texto.salvar);
    expect(api.salvar.mock.calls.map((chamada) => chamada[2].versaoDoRascunho)).toEqual([4, 5]);
    expect(textos()).toContain(texto.salvo);
    await publicar();
    expect(api.publicar).toHaveBeenLastCalledWith('v-1', 'av-1', 6);
  });

  it.each(['salvar', 'publicar'] as const)('conflito ao %s sem conseguir recarregar mantém o digitado', async (acao) => {
    const api = {
      salvar: vi.fn().mockRejectedValue(conflito()), publicar: vi.fn().mockRejectedValue(conflito()),
      listar: vi.fn().mockRejectedValue(new Error('rede')),
    };
    await montar(api);
    if (acao === 'salvar') { await digitar('Digitado aqui'); await tocar(texto.salvar); } else await publicar();
    expect(textos()).toContain(texto.erroRecarregarRascunho);
    expect(objetivos().props.value).toBe(acao === 'salvar' ? 'Digitado aqui' : 'Inicial');
  });

  it('409 de avaliação já publicada continua como antes', async () => {
    const publicada = { ...base, publicadaEm: '2026-12-20T10:00:00Z' };
    const api = {
      salvar: vi.fn().mockRejectedValue(conflito()), publicar: vi.fn().mockRejectedValue(conflito()),
      listar: vi.fn().mockResolvedValue([publicada]),
    };
    const { onPublicar } = await montar(api);
    await tocar(texto.salvar);
    expect(textos()).toContain(texto.erroSalvar);
    expect(textos()).not.toContain(texto.rascunhoMudou);
    await publicar();
    expect(onPublicar).toHaveBeenCalledWith(publicada);
  });

  async function primeiraGravacaoSemResposta(noServidor: string, falha: Error = new Error('rede')) {
    const api = {
      salvar: vi.fn().mockRejectedValueOnce(falha).mockResolvedValue({ ...base, versaoDoRascunho: 2 }),
      listar: vi.fn(),
    };
    await montar(api, null);
    await digitar('Primeira');
    await tocar(texto.salvar);
    const [, id, dados] = api.salvar.mock.calls[0];
    api.listar.mockResolvedValue([{ ...base, ...dados, id, objetivos: noServidor, versaoDoRascunho: 1 }]);
    await tocar(texto.salvar);
    return api;
  }

  it('resposta perdida na primeira gravação: repetir manda a versão que está lá', async () => {
    const api = await primeiraGravacaoSemResposta('Primeira');
    expect(api.salvar.mock.calls[1][2].versaoDoRascunho).toBe(1);
  });

  it.each([408, 500, 502, 504])('primeira gravação respondida com %i: confere o servidor antes de repetir', async (status) => {
    const api = await primeiraGravacaoSemResposta('Mudado lá', new AvaliacoesApiError(status));
    expect(api.salvar).toHaveBeenCalledTimes(1);
    expect(textos()).toContain(texto.rascunhoMudou);
  });

  it('um 503 depois de um 500 não faz esquecer que algo pode ter sido gravado', async () => {
    const api = {
      salvar: vi.fn().mockRejectedValueOnce(new AvaliacoesApiError(500)).mockRejectedValueOnce(new AvaliacoesApiError(503)),
      listar: vi.fn().mockResolvedValue([]),
    };
    await montar(api, null);
    await tocar(texto.salvar);
    await tocar(texto.salvar);
    await tocar(texto.salvar);
    expect(api.listar).toHaveBeenCalledTimes(2);
  });

  it('503 na primeira gravação: consulta o servidor antes de repetir', async () => {
    const api = {
      salvar: vi.fn().mockRejectedValueOnce(new AvaliacoesApiError(503)).mockResolvedValue({ ...base, versaoDoRascunho: 1 }),
      listar: vi.fn().mockResolvedValue([]),
    };
    await montar(api, null);
    await tocar(texto.salvar);
    await tocar(texto.salvar);
    expect(api.listar).toHaveBeenCalledTimes(1);
    expect(api.salvar).toHaveBeenCalledTimes(2);
  });

  it('resposta perdida e rascunho já mudado em outro aparelho: não grava por cima', async () => {
    const api = await primeiraGravacaoSemResposta('Mudado lá');
    expect(api.salvar).toHaveBeenCalledTimes(1);
    expect(textos()).toContain(texto.rascunhoMudou);
  });
});
