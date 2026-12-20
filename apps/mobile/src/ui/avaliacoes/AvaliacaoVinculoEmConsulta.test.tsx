import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApi, AvaliacoesApiError } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { vinculoEmConsulta } from '../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';

import { EditarAvaliacao } from './EditarAvaliacao';
import { avaliacaoText } from './translations';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const midia = vi.hoisted(() => ({ pick: vi.fn(), manipulate: vi.fn() }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
}));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: midia.pick }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: midia.manipulate }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    exists = true;
    size = 512;
    constructor(path: string) { this.uri = path; }
    delete() { this.exists = false; }
  },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));

const baseUrl = 'https://academia.example.test/api/v1';
const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: 'vinculo-1', data: '2026-11-25', publicadaEm: '2026-11-25T14:00:00Z', revisao: 1, objetivos: 'Ganhar força',
};
const rascunho: Avaliacao = { ...publicada, publicadaEm: null, fotos: [] };
const recusaDoVinculo = () => Response.json({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: 'recusado' }, { status: 403 });

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  idioma.atual = 'pt-BR';
  midia.pick.mockReset();
  midia.manipulate.mockReset();
});

/** A API real do app sobre um servidor que recusa toda escrita; a leitura não deveria ser pedida. */
function servidor(resposta: () => Response) {
  const fetchFn = vi.fn<typeof fetch>(async () => resposta());
  return { fetchFn, api: new AvaliacoesApi(baseUrl, async () => 'token-de-teste', fetchFn) };
}
async function montar(api: AvaliacoesApi, props: Partial<Parameters<typeof EditarAvaliacao>[0]> = {}) {
  const callbacks = { onSalvar: vi.fn(), onPublicar: vi.fn(), onVoltar: vi.fn() };
  await act(async () => { renderer = TestRenderer.create(<EditarAvaliacao api={api} vinculoId="vinculo-1" {...callbacks} {...props} />); });
  return callbacks;
}
function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((text) => text.props.children === label));
}
async function tocar(label: string) {
  expect(botao(label), label).toBeDefined();
  await act(async () => { await botao(label)!.props.onPress(); });
}
const alertas = () => renderer!.root.findAllByType('Text').filter((node) => node.props.accessibilityRole === 'alert')
  .map((node) => [node.props.children].flat().join(''));
async function preencherData() {
  const data = renderer!.root.findAllByType('TextInput').find((node) => node.props.accessibilityLabel === avaliacaoText[idioma.atual].data);
  await act(async () => { data!.props.onChangeText('2026-12-02'); });
}
function fotoEscolhida() {
  midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///foto.jpg', width: 1200 }] });
  midia.manipulate.mockReturnValue({ resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///normalizada.jpg' }) }) }) });
}

describe('avaliação recusada porque o vínculo está em modo de consulta (lista de vínculos desatualizada)', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s salvar o rascunho diz o motivo do vínculo, não a falha genérica', async (locale) => {
    idioma.atual = locale;
    const text = avaliacaoText[locale];
    const { api } = servidor(recusaDoVinculo);
    const { onSalvar } = await montar(api);
    await preencherData();
    await tocar(text.salvar);

    expect(alertas()).toEqual([text.suspensaVinculo]);
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s publicar diz o motivo do vínculo sem consultar a lista de novo', async (locale) => {
    idioma.atual = locale;
    const text = avaliacaoText[locale];
    const { api, fetchFn } = servidor(recusaDoVinculo);
    const { onPublicar } = await montar(api, { avaliacao: rascunho });
    await tocar(text.publicar);
    await tocar(text.confirma);

    expect(alertas()).toEqual([text.suspensaVinculo]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(onPublicar).not.toHaveBeenCalled();
  });

  it('corrigir a avaliação publicada diz o motivo do vínculo, não o de reenviar a correção', async () => {
    const text = avaliacaoText['pt-BR'];
    const { api } = servidor(recusaDoVinculo);
    const { onPublicar } = await montar(api, { avaliacao: publicada, modoCorrecao: true });
    await tocar(text.corrigir);
    await tocar(text.confirmaCorrecao);

    expect(alertas()).toEqual([text.suspensaVinculo]);
    expect(onPublicar).not.toHaveBeenCalled();
  });

  it('anexar foto diz o motivo do vínculo, não o de escolher a imagem de novo', async () => {
    const text = avaliacaoText['pt-BR'];
    fotoEscolhida();
    const { api } = servidor(recusaDoVinculo);
    await montar(api, { avaliacao: rascunho });
    await tocar(text.adicionarFoto);

    expect(alertas()).toEqual([text.suspensaVinculo]);
    expect(botao(text.repetirFoto)).toBeUndefined();
  });

  it.each([
    ['403 com outro código', () => Response.json({ statusCode: 403, code: 'ASSINATURA_EM_CONSULTA' }, { status: 403 })],
    ['403 sem corpo legível', () => new Response('recusado', { status: 403 })],
    ['outro status com o mesmo corpo', () => Response.json({ code: 'VINCULO_EM_CONSULTA' }, { status: 409 })],
  ])('%s segue com a mensagem comum de salvar', async (_caso, resposta) => {
    const text = avaliacaoText['pt-BR'];
    const { api } = servidor(resposta);
    await montar(api);
    await preencherData();
    await tocar(text.salvar);

    expect(alertas()).toEqual([text.erroSalvar]);
  });
});

describe('AvaliacoesApi: código da recusa', () => {
  const salvar = (resposta: Response) => servidor(() => resposta).api.salvar('vinculo-1', 'avaliacao-1', { data: '2026-12-02' }).catch((erro: unknown) => erro);

  it('o 403 VINCULO_EM_CONSULTA vira erro reconhecível, com o status preservado', async () => {
    const erro = await salvar(recusaDoVinculo());
    expect(erro).toBeInstanceOf(AvaliacoesApiError);
    expect(erro).toMatchObject({ status: 403, code: 'VINCULO_EM_CONSULTA' });
    expect(vinculoEmConsulta(erro)).toBe(true);
  });

  it('a leitura recusada segue sem código: a tela trata 403 de consulta como acesso revogado', async () => {
    const erro = await servidor(() => new Response('', { status: 403 })).api.listar('vinculo-1', 'personal').catch((falha: unknown) => falha);
    expect(erro).toMatchObject({ status: 403 });
    expect((erro as AvaliacoesApiError).code).toBeUndefined();
    expect(vinculoEmConsulta(erro)).toBe(false);
  });

  it('um objeto qualquer com o mesmo código não é confundido com a recusa da API', () => {
    expect(vinculoEmConsulta({ code: 'VINCULO_EM_CONSULTA' })).toBe(false);
  });
});
