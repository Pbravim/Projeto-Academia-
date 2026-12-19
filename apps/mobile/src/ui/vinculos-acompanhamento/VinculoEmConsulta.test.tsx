import type {
  Avaliacao, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo, RegistroVinculoAcompanhamento,
} from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { PrescricoesApi, PrescricoesApiError, vinculoEmConsulta } from '../../infrastructure/prescricoes/PrescricoesApi';
import { avaliacaoText } from '../avaliacoes/translations';
import { chatText, textoSomenteLeitura } from '../chat-acompanhamento/translations';

import { vinculoText } from './translations';
import { VinculosAcompanhamentoSection } from './VinculosAcompanhamentoSection';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: { OS: 'android' },
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'),
  FlatList: ({ data, renderItem, ListEmptyComponent }: {
    data: MensagemAcompanhamento[];
    renderItem: (linha: { item: MensagemAcompanhamento }) => ReactNode;
    ListEmptyComponent: ReactNode;
  }) => data.length ? data.map((item) => createElement('Row', { key: item.id }, renderItem({ item }))) : ListEmptyComponent,
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));

const baseUrl = 'https://academia.example.test/api/v1';
const ativo: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Bia', papel: 'personal', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
// Como o servidor marca, só para o personal, o vínculo em consulta pela redução do limite de alunos ativos.
const emConsulta: RegistroVinculoAcompanhamento = { ...ativo, emConsulta: true };
const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: 'vinculo-1', data: '2026-11-25', publicadaEm: '2026-11-25T14:00:00Z', revisao: 1, objetivos: 'Ganhar força',
};
const rascunho: Avaliacao = { id: 'avaliacao-2', vinculoId: 'vinculo-1', data: '2026-11-26', publicadaEm: null, revisao: 1 };

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  idioma.atual = 'pt-BR';
});

function avaliacoes() {
  return {
    listar: vi.fn().mockResolvedValue([publicada, rascunho]), salvar: vi.fn(), publicar: vi.fn(), corrigir: vi.fn(),
    historico: vi.fn(), marcarVista: vi.fn(), anexarFoto: vi.fn(), abrirFoto: vi.fn(),
  } as unknown as AvaliacoesClient;
}
function botao(rotulo: string | RegExp) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((text) =>
    typeof rotulo === 'string' ? text.props.children === rotulo : rotulo.test(String(text.props.children))));
}
async function tocar(rotulo: string | RegExp) {
  expect(botao(rotulo), String(rotulo)).toBeDefined();
  await act(async () => { await botao(rotulo)!.props.onPress(); });
}
const textos = () => renderer!.root.findAllByType('Text').map((node) => [node.props.children].flat().join(''));

async function abrirVinculos(props: Partial<Parameters<typeof VinculosAcompanhamentoSection>[0]>, registros: RegistroVinculoAcompanhamento[]) {
  const api = { consultar: vi.fn(async (papel: PapelNoVinculo) => registros.filter((item) => item.papel === papel)), encerrar: vi.fn() };
  await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} {...props} />); });
  await tocar(vinculoText[idioma.atual].abrir);
}

describe('vínculo em modo de consulta pela redução do limite de alunos ativos', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s a lista diz o motivo e as avaliações ficam só para leitura, com texto próprio', async (locale) => {
    idioma.atual = locale;
    const text = avaliacaoText[locale];
    await abrirVinculos({ avaliacoes: avaliacoes() }, [emConsulta]);

    expect(textos()).toContain(vinculoText[locale].emConsulta);
    await tocar(text.avaliacoes);
    expect(botao(text.nova)!.props.disabled).toBe(true);
    expect(botao(new RegExp(`^${text.rascunho} · `))!.props.disabled).toBe(true);
    // O motivo é o do vínculo, não o da assinatura: a conta do personal segue atendendo os demais.
    expect(textos()).toContain(text.suspensaVinculo);
    expect(textos()).not.toContain(text.suspensaAssinatura);
    await tocar(new RegExp(`^${text.avaliacao} · `));
    expect(textos().join(' ')).toContain('Ganhar força');
    expect(botao(text.corrigir)!.props.disabled).toBe(true);
  });

  it('o vínculo ativo comum segue sem aviso e com as avaliações habilitadas', async () => {
    await abrirVinculos({ avaliacoes: avaliacoes() }, [ativo]);
    expect(textos()).not.toContain(vinculoText['pt-BR'].emConsulta);
    await tocar(avaliacaoText['pt-BR'].avaliacoes);
    expect(botao(avaliacaoText['pt-BR'].nova)!.props.disabled).toBe(false);
    expect(textos()).not.toContain(avaliacaoText['pt-BR'].suspensaVinculo);
  });

  it.each(['pt-BR', 'en-US'] as const)('a conversa do personal em %s mostra o motivo do vínculo em consulta', async (locale) => {
    idioma.atual = locale;
    const pagina: PaginaConversaAcompanhamento = {
      estado: 'ativo', podeEnviar: false, anterior: null, vinculoEmConsulta: true,
      mensagens: [{ id: 'm-1', autor: 'personal', texto: 'Mensagem anterior', enviadaEm: '2026-12-02T14:00:00Z' }],
    };
    const chat = new ChatAcompanhamentoApi(
      baseUrl, async () => 'token-de-teste', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(pagina), { status: 200 })),
    );
    await abrirVinculos({ chat }, [emConsulta]);
    await tocar(`${chatText[locale].abrir} · Bia`);

    expect(textos().join(' ')).toContain('Mensagem anterior');
    expect(textos()).toContain(chatText[locale].somenteLeituraVinculoEmConsulta);
    expect(textos()).not.toContain(chatText[locale].somenteLeitura);
    expect(botao(chatText[locale].enviar)).toBeUndefined();
  });

  it('sem a marca do servidor, o aviso da conversa segue o motivo de sempre', () => {
    const text = chatText['pt-BR'];
    expect(textoSomenteLeitura(text, 'personal', undefined)).toBe(text.somenteLeitura);
    expect(textoSomenteLeitura(text, 'aluno', 'CONVERSA_SOMENTE_LEITURA')).toBe(text.somenteLeituraAssinatura.aluno);
    expect(textoSomenteLeitura(text, 'personal', undefined, true)).toBe(text.somenteLeituraVinculoEmConsulta);
  });
});

describe('recusa VINCULO_EM_CONSULTA nas rotas de ficha e de peça', () => {
  const api = (resposta: Response) => new PrescricoesApi(baseUrl, async () => 'token-de-teste', vi.fn<typeof fetch>(async () => resposta));
  const recusa = (status: number, corpo?: string) => new Response(corpo ?? 'recusado', { status });
  const publicar = (resposta: Response) => api(resposta)
    .publicar({ id: 'ficha-1', vinculoId: 'vinculo-1', nome: 'Ficha A', exercicioIds: ['e-1'] }).catch((erro: unknown) => erro);

  it('o 403 com o código vira erro reconhecível, para a tela dizer o motivo próprio', async () => {
    const erro = await publicar(recusa(403, JSON.stringify({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' })));
    expect(erro).toBeInstanceOf(PrescricoesApiError);
    expect(erro).toMatchObject({ status: 403, code: 'VINCULO_EM_CONSULTA' });
    expect(vinculoEmConsulta(erro)).toBe(true);
  });

  it.each([
    ['403 com outro código', recusa(403, JSON.stringify({ code: 'ASSINATURA_EM_CONSULTA' }))],
    ['403 sem corpo legível', recusa(403)],
    ['outro status com o mesmo corpo', recusa(409, JSON.stringify({ code: 'VINCULO_EM_CONSULTA' }))],
  ])('%s segue como falha comum', async (_caso, resposta) => {
    const erro = await publicar(resposta);
    expect(erro).toBeInstanceOf(PrescricoesApiError);
    expect((erro as PrescricoesApiError).code).toBeUndefined();
    expect(vinculoEmConsulta(erro)).toBe(false);
  });

  it('erro que não veio da API não é confundido com a recusa', () => {
    expect(vinculoEmConsulta(new Error('rede'))).toBe(false);
  });
});
