import type { Avaliacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApi } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { VinculoAcompanhamentoCard } from '../vinculos-acompanhamento/VinculoAcompanhamentoCard';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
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
});
