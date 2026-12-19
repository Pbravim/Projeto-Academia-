import type {
  Avaliacao, ConsultaAssinaturaProfissional, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo,
  RegistroVinculoAcompanhamento,
} from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { avaliacaoText } from '../avaliacoes/translations';
import { chatText } from '../chat-acompanhamento/translations';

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
const comoPersonal: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Bia', papel: 'personal', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const comoAluno: RegistroVinculoAcompanhamento = { ...comoPersonal, id: 'vinculo-2', nome: 'Ana', papel: 'aluno' };
const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: 'vinculo-1', data: '2026-11-25', publicadaEm: '2026-11-25T14:00:00Z', revisao: 1, objetivos: 'Ganhar força',
};
const rascunho: Avaliacao = { id: 'avaliacao-2', vinculoId: 'vinculo-1', data: '2026-11-26', publicadaEm: null, revisao: 1 };
const assinatura = (acesso?: ConsultaAssinaturaProfissional['acesso']) => ({
  consultar: vi.fn(async () => ({ acesso }) as ConsultaAssinaturaProfissional),
});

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

async function abrirVinculos(props: Partial<Parameters<typeof VinculosAcompanhamentoSection>[0]>, registros = [comoPersonal]) {
  const api = { consultar: vi.fn(async (papel: PapelNoVinculo) => registros.filter((item) => item.papel === papel)), encerrar: vi.fn() };
  await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} {...props} />); });
  await tocar(vinculoText[idioma.atual].abrir);
}

describe('avaliações do personal sob a assinatura', () => {
  it.each(['pt-BR', 'en-US'] as const)('em consulta (%s) desabilita registrar, editar rascunho e corrigir, com o motivo', async (locale) => {
    idioma.atual = locale;
    const text = avaliacaoText[locale];
    const cliente = assinatura('em-consulta');
    await abrirVinculos({ avaliacoes: avaliacoes(), assinatura: cliente });
    expect(cliente.consultar).toHaveBeenCalledTimes(1);
    await tocar(text.avaliacoes);

    expect(botao(text.nova)!.props.disabled).toBe(true);
    expect(botao(new RegExp(`^${text.rascunho} · `))!.props.disabled).toBe(true);
    expect(textos()).toContain(text.suspensaAssinatura);
    // A leitura continua: a avaliação publicada abre, só a correção fica desabilitada.
    await tocar(new RegExp(`^${text.avaliacao} · `));
    expect(textos().join(' ')).toContain('Ganhar força');
    expect(botao(text.corrigir)!.props.disabled).toBe(true);
  });

  it.each([
    ['na tolerância', assinatura('em-tolerancia')],
    ['com assinatura vigente', assinatura('vigente')],
    ['sem assinatura contratada', assinatura(undefined)],
    ['quando a consulta da assinatura falha', { consultar: vi.fn(async () => { throw new Error('rede'); }) }],
  ])('%s as avaliações seguem habilitadas e sem aviso', async (_caso, cliente) => {
    await abrirVinculos({ avaliacoes: avaliacoes(), assinatura: cliente });
    await tocar(avaliacaoText['pt-BR'].avaliacoes);
    expect(botao(avaliacaoText['pt-BR'].nova)!.props.disabled).toBe(false);
    expect(textos()).not.toContain(avaliacaoText['pt-BR'].suspensaAssinatura);
  });

  it('não consulta a assinatura de quem só é aluno, e o aluno segue lendo suas avaliações', async () => {
    const cliente = assinatura('em-consulta');
    await abrirVinculos({ avaliacoes: avaliacoes(), assinatura: cliente }, [comoAluno]);
    expect(cliente.consultar).not.toHaveBeenCalled();
    await tocar(avaliacaoText['pt-BR'].recebidas);
    expect(textos()).not.toContain(avaliacaoText['pt-BR'].suspensaAssinatura);
  });
});

describe('conversa sob a assinatura em modo de consulta', () => {
  // O servidor manda um motivo por papel: o do aluno é neutro e não fala da assinatura do personal.
  const motivoDe = { personal: 'ASSINATURA_EM_CONSULTA', aluno: 'CONVERSA_SOMENTE_LEITURA' } as const;
  const pagina = (papel?: PapelNoVinculo): PaginaConversaAcompanhamento => ({
    estado: 'ativo', podeEnviar: false, anterior: null,
    mensagens: [{ id: 'm-1', autor: 'personal', texto: 'Mensagem anterior', enviadaEm: '2026-12-02T14:00:00Z' }],
    ...(papel ? { motivoSomenteLeitura: motivoDe[papel] } : {}),
  });
  const chat = (resposta: PaginaConversaAcompanhamento) => new ChatAcompanhamentoApi(
    baseUrl, async () => 'token-de-teste', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(resposta), { status: 200 })),
  );

  it.each([
    ['pt-BR', comoPersonal], ['pt-BR', comoAluno], ['en-US', comoPersonal], ['en-US', comoAluno],
  ] as const)('em %s mostra a conversa e o motivo próprio de cada parte', async (locale, registro) => {
    idioma.atual = locale;
    const text = chatText[locale];
    await abrirVinculos({ chat: chat(pagina(registro.papel)) }, [registro]);
    await tocar(`${text.abrir} · ${registro.nome}`);
    expect(textos().join(' ')).toContain('Mensagem anterior');
    expect(textos()).toContain(text.somenteLeituraAssinatura[registro.papel]);
    expect(textos()).not.toContain(text.somenteLeitura);
    expect(botao(text.enviar)).toBeUndefined();
  });

  it.each(['pt-BR', 'en-US'] as const)('o texto do aluno em %s não menciona assinatura, cobrança nem renovação', (locale) => {
    expect(chatText[locale].somenteLeituraAssinatura.aluno).not.toMatch(/assinatura|subscription|renov|renew|pagamento|payment|venc|expir/i);
  });

  it('sem motivo de assinatura mantém o aviso genérico de leitura', async () => {
    await abrirVinculos({ chat: chat(pagina()) }, [comoAluno]);
    await tocar(`${chatText['pt-BR'].abrir} · Ana`);
    expect(textos()).toContain(chatText['pt-BR'].somenteLeitura);
  });
});
