import type { Avaliacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApi } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { VinculoAcompanhamentoCard } from '../vinculos-acompanhamento/VinculoAcompanhamentoCard';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const midia = vi.hoisted(() => ({
  pick: vi.fn(), manipulate: vi.fn(), arquivosApagados: [] as string[],
}));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'), Modal: host('Modal'),
  AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: midia.pick }));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: midia.manipulate }, SaveFormat: { JPEG: 'jpeg' },
}));
vi.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    uri: string;
    exists = true;
    size = 321;
    constructor(path: object | string, name?: string) {
      this.uri = typeof path === 'string' ? path : `cache://${name}`;
    }
    create() {}
    write() {}
    delete() { midia.arquivosApagados.push(this.uri); this.exists = false; }
  },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const baseUrl = 'https://academia.example.test/api/v1';
const registro: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Júlia', papel: 'personal', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: registro.id, data: '2026-11-25',
  publicadaEm: '2026-11-25T14:00:00Z', objetivos: 'Ganhar força', pesoKg: 72.5,
  circunferencias: [{ nome: 'Braço', valorCm: 30.5 }],
  testes: [{ nome: 'Prancha', resultado: '90', unidade: 's' }],
};
const resposta = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const onEncerrar = async () => {};
let renderer: ReactTestRenderer | undefined;

async function montar(vinculo: RegistroVinculoAcompanhamento, api: AvaliacoesApi) {
  const tela = <VinculoAcompanhamentoCard key={vinculo.papel} registro={vinculo} onEncerrar={onEncerrar} avaliacoes={api} />;
  await act(async () => {
    if (renderer) renderer.update(tela);
    else renderer = TestRenderer.create(tela);
  });
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((text) => text.props.children === label),
  );
}

async function tocar(label: string) {
  const node = botao(label);
  expect(node, label).toBeDefined();
  expect(node!.props.disabled).not.toBe(true);
  await act(async () => { node!.props.onPress(); });
}

async function preencher(label: string, valor: string) {
  const input = renderer!.root.findAllByType('TextInput').find((node) => node.props.accessibilityLabel === label);
  expect(input, label).toBeDefined();
  await act(async () => { input!.props.onChangeText(valor); });
}

function textos() {
  return renderer!.root.findAllByType('Text').map((node) => node.props.children).flat();
}

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  midia.pick.mockReset();
  midia.manipulate.mockReset();
  midia.arquivosApagados.length = 0;
  vi.unstubAllGlobals();
});

describe('Avaliações no vínculo de acompanhamento', () => {
  it('preserva a edição após falha, retoma um rascunho salvo e publica após confirmação', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockResolvedValueOnce(resposta({}, 503))
      .mockImplementationOnce(async (_url, init) => resposta({
        ...JSON.parse(init?.body as string), id: 'avaliacao-1', vinculoId: registro.id, publicadaEm: null,
      }))
      .mockResolvedValueOnce(resposta(publicada));
    await montar(registro, new AvaliacoesApi(baseUrl, async () => 'token-personal', fetchFn));
    await tocar('Avaliações');
    await tocar('Nova avaliação');
    await preencher('Data da avaliação (AAAA-MM-DD)', '2026-11-25');
    await preencher('Objetivos', 'Ganhar força');
    await preencher('Peso (kg)', '-1');
    await tocar('Salvar rascunho');
    expect(textos()).toContain('Informe uma medida maior que zero.');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await preencher('Peso (kg)', '72,5');
    await tocar('Adicionar circunferência');
    await preencher('Região medida 1', 'Braço');
    await preencher('Circunferência (cm) 1', '30,5');
    await tocar('Adicionar teste');
    await preencher('Nome do teste 1', 'Prancha');
    await preencher('Resultado 1', '90');
    await preencher('Unidade 1', 's');
    await tocar('Salvar rascunho');
    expect(textos()).toContain('Não foi possível salvar. Tente novamente.');
    await tocar('Salvar rascunho');
    const [, requisicao] = fetchFn.mock.calls[2];
    expect(fetchFn.mock.calls[2][0]).toEqual(fetchFn.mock.calls[1][0]);
    expect(requisicao).toMatchObject({ method: 'PUT', headers: { Authorization: 'Bearer token-personal' } });
    expect(JSON.parse(requisicao?.body as string)).toEqual({
      data: publicada.data, objetivos: publicada.objetivos, pesoKg: publicada.pesoKg,
      circunferencias: publicada.circunferencias, testes: publicada.testes,
    });
    expect(textos()).toContain('Rascunho salvo.');
    await tocar('Voltar às avaliações');
    await tocar('Rascunho · 25/11/2026');
    await tocar('Publicar avaliação');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    await tocar('Confirmar publicação');
    expect(fetchFn).toHaveBeenLastCalledWith(
      `${baseUrl}/avaliacoes/vinculos/${registro.id}/${publicada.id}/publicar`,
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer token-personal' } }),
    );
    expect(textos()).toContain('Avaliação publicada.');
    await tocar('Avaliação · 25/11/2026');
    expect(textos()).toContain('Ganhar força');
  });

  it('consulta no papel de aluno após o encerramento e remove ações do personal encerrado', async () => {
    const encerrado = { ...registro, estado: 'encerrado', encerradoEm: '2026-11-26T14:00:00Z' } as const;
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([], 503))
      .mockResolvedValueOnce(resposta([publicada]));
    const api = new AvaliacoesApi(baseUrl, async () => 'token-aluno', fetchFn);
    await montar(encerrado, api);
    expect(botao('Avaliações')).toBeUndefined();
    await montar({ ...encerrado, papel: 'aluno', nome: 'Ana Personal' }, api);
    await tocar('Avaliações publicadas');
    expect(textos()).toContain('Não foi possível consultar as avaliações.');
    await tocar('Tentar novamente');
    expect(fetchFn).toHaveBeenLastCalledWith(
      `${baseUrl}/avaliacoes/vinculos/${registro.id}/consulta/aluno`,
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token-aluno' } }),
    );
    expect(botao('Nova avaliação')).toBeUndefined();
    await tocar('Avaliação · 25/11/2026');
    expect(textos()).toEqual(expect.arrayContaining(['Ganhar força', '72,5 kg', '30,5 cm', '90 s']));
    expect(botao('Publicar avaliação')).toBeUndefined();
    expect(renderer!.root.findAllByType('TextInput')).toHaveLength(0);
  });

  it('normaliza e reenvia a foto sem guardar a cópia após a tentativa', async () => {
    class FormDataFoto {
      campos: Array<[string, unknown]> = [];
      append(nome: string, valor: unknown) { this.campos.push([nome, valor]); }
    }
    vi.stubGlobal('FormData', FormDataFoto);
    let concluirEnvio: (resposta: Response) => void = () => {};
    const respostaUpload = new Promise<Response>((resolve) => { concluirEnvio = resolve; });
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockImplementationOnce(async (_url, init) => resposta({
        ...JSON.parse(init?.body as string), id: 'avaliacao-1', vinculoId: registro.id, publicadaEm: null,
      }))
      .mockResolvedValueOnce(resposta({}, 503))
      .mockReturnValueOnce(respostaUpload);
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///original.png', width: 80, height: 60 }] });
    midia.manipulate.mockReturnValue({
      resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///normalizada.jpg' }) }) }),
    });
    await montar(registro, new AvaliacoesApi(baseUrl, async () => 'token-personal', fetchFn));
    await tocar('Avaliações');
    await tocar('Nova avaliação');
    await preencher('Data da avaliação (AAAA-MM-DD)', '2026-11-25');
    await tocar('Salvar rascunho');
    await tocar('Adicionar foto');
    expect(textos()).toContain('Não foi possível enviar a foto. Escolha a imagem novamente para tentar.');
    expect(midia.arquivosApagados).toContain('file:///normalizada.jpg');
    await tocar('Publicar avaliação');
    await tocar('Tentar enviar foto novamente');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(botao('Enviando foto…')?.props.disabled).toBe(true);
    expect(fetchFn.mock.calls[3]?.[1]?.headers).not.toHaveProperty('Content-Type');
    expect(fetchFn.mock.calls[3]?.[1]?.body).toBeInstanceOf(FormData);
    expect((fetchFn.mock.calls[3]?.[1]?.body as unknown as FormDataFoto).campos[0]).toEqual(['foto', {
      uri: 'file:///normalizada.jpg', name: 'foto-avaliacao.jpg', type: 'image/jpeg',
    }]);
    expect(botao('Publicando…')?.props.disabled).toBe(true);
    await act(async () => { concluirEnvio(resposta({ id: 'foto-1' })); await respostaUpload; });
    expect(renderer!.root.findAllByType('Text').some((node) =>
      Array.isArray(node.props.children) && node.props.children.join('') === 'Fotos anexadas: 1',
    )).toBe(true);
    expect(midia.pick).toHaveBeenCalledTimes(2);
    expect(midia.manipulate).toHaveBeenCalledWith('file:///original.png');
    expect(midia.arquivosApagados).toContain('file:///normalizada.jpg');
  });

  it('reconcilia a publicação feita em outro dispositivo após conflito no upload', async () => {
    class FormDataFoto {
      append() {}
    }
    vi.stubGlobal('FormData', FormDataFoto);
    let idAvaliacao = '';
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([]))
      .mockImplementationOnce(async (url, init) => {
        idAvaliacao = decodeURIComponent(new URL(String(url)).pathname.split('/').at(-1) ?? '');
        return resposta({ ...JSON.parse(init?.body as string), id: idAvaliacao, vinculoId: registro.id, publicadaEm: null });
      })
      .mockResolvedValueOnce(resposta({}, 409))
      .mockImplementationOnce(async () => resposta([{ ...publicada, id: idAvaliacao }]));
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///original.png', width: 80, height: 60 }] });
    midia.manipulate.mockReturnValue({
      resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///normalizada.jpg' }) }) }),
    });
    await montar(registro, new AvaliacoesApi(baseUrl, async () => 'token-personal', fetchFn));
    await tocar('Avaliações');
    await tocar('Nova avaliação');
    await preencher('Data da avaliação (AAAA-MM-DD)', '2026-11-25');
    await tocar('Salvar rascunho');
    await tocar('Adicionar foto');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(fetchFn).toHaveBeenLastCalledWith(
      `${baseUrl}/avaliacoes/vinculos/${registro.id}/consulta/personal`,
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token-personal' } }),
    );
    expect(textos()).toContain('Avaliação publicada.');
    expect(botao('Avaliação · 25/11/2026')).toBeDefined();
    expect(botao('Adicionar foto')).toBeUndefined();
    expect(textos()).not.toContain('Não foi possível enviar a foto. Escolha a imagem novamente para tentar.');
  });

  it('busca binário autenticado sob demanda e limpa a imagem ao trocar de vínculo', async () => {
    const comFoto: Avaliacao = { ...publicada, fotos: [{ id: 'foto-privada', tipo: 'image/png', tamanho: 3 }] };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(resposta([comFoto]))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
        headers: { 'Content-Type': 'image/png' },
      }))
      .mockResolvedValueOnce(resposta([]));
    const api = new AvaliacoesApi(baseUrl, async () => 'token-aluno', fetchFn);
    const encerrado = { ...registro, estado: 'encerrado', encerradoEm: '2026-11-26T14:00:00Z' } as const;
    await montar({ ...encerrado, papel: 'aluno' }, api);
    await tocar('Avaliações publicadas');
    await tocar('Avaliação · 25/11/2026');
    await tocar('Ver foto 1');
    expect(fetchFn).toHaveBeenLastCalledWith(
      `${baseUrl}/avaliacoes/vinculos/${registro.id}/consulta/aluno/${comFoto.id}/fotos/foto-privada`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token-aluno' } }),
    );
    expect(renderer!.root.findByType('Image').props.accessibilityLabel).toBe('Ver foto 1');
    expect(renderer!.root.findByType('Image').props.cachePolicy).toBe('none');
    await montar({ ...encerrado, id: 'vinculo-novo', papel: 'aluno' }, api);
    expect(textos()).not.toContain('Ver foto 1');
    expect(midia.arquivosApagados.some((uri) => uri.startsWith('cache://avaliacao-'))).toBe(true);
  });
});
