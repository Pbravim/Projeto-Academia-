import type { MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatAcompanhamentoApi } from '../../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { vinculoText } from '../vinculos-acompanhamento/translations';
import { VinculosAcompanhamentoSection } from '../vinculos-acompanhamento/VinculosAcompanhamentoSection';

import { chatText, textoSomenteLeitura } from './translations';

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
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../avaliacoes/AvaliacoesVinculo', () => ({ AvaliacoesVinculo: () => null }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));

const baseUrl = 'https://academia.example.test/api/v1';
const registro = (papel: PapelNoVinculo): RegistroVinculoAcompanhamento => ({
  id: 'vinculo-1', nome: 'Bia', papel, estado: 'ativo', iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
});
const pagina = (motivoSomenteLeitura: PaginaConversaAcompanhamento['motivoSomenteLeitura']): PaginaConversaAcompanhamento => ({
  estado: 'ativo', podeEnviar: false, anterior: null, motivoSomenteLeitura,
  mensagens: [{ id: 'm-1', autor: 'personal', texto: 'Mensagem anterior', enviadaEm: '2026-12-02T14:00:00Z' }],
});

let renderer: ReactTestRenderer | undefined;
const textos = () => renderer!.root.findAllByType('Text' as never).flatMap((no) => no.props.children);
const botao = (rotulo: string) => renderer!.root.findAllByType('Pressable' as never)
  .find((no) => no.props.accessibilityLabel === rotulo || no.findAllByType('Text' as never).some((t) => t.props.children === rotulo));
async function tocar(rotulo: string) {
  expect(botao(rotulo)).toBeDefined();
  await act(async () => { botao(rotulo)!.props.onPress(); });
}

async function abrirConversa(papel: PapelNoVinculo, resposta: PaginaConversaAcompanhamento) {
  const fetchFn = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(resposta), { status: 200 }));
  const api = { consultar: vi.fn(async (p: PapelNoVinculo) => (p === papel ? [registro(papel)] : [])), encerrar: vi.fn() };
  const chat = new ChatAcompanhamentoApi(baseUrl, async () => 'token-de-teste', fetchFn);
  await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} chat={chat} />); });
  await tocar(vinculoText[idioma.atual].abrir);
  await tocar(`${chatText[idioma.atual].abrir} · Bia`);
}

afterEach(() => {
  act(() => { renderer?.unmount(); });
  renderer = undefined;
  idioma.atual = 'pt-BR';
});

describe('conversa em modo de consulta na transição do piloto', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s o personal do piloto lê que o envio volta ao contratar a assinatura', async (locale) => {
    idioma.atual = locale;
    const text = chatText[locale];
    await abrirConversa('personal', pagina('TRANSICAO_PILOTO_EM_CONSULTA'));
    expect(textos().join(' ')).toContain('Mensagem anterior');
    expect(textos()).toContain(text.somenteLeituraTransicaoPiloto);
    expect(textos()).not.toContain(text.somenteLeituraAssinatura.personal);
    expect(botao(text.enviar)).toBeUndefined();
  });

  it('o personal com assinatura vencida segue lendo o texto de renovação', async () => {
    await abrirConversa('personal', pagina('ASSINATURA_EM_CONSULTA'));
    expect(textos()).toContain(chatText['pt-BR'].somenteLeituraAssinatura.personal);
    expect(textos()).not.toContain(chatText['pt-BR'].somenteLeituraTransicaoPiloto);
  });

  it('o aluno segue só com o texto neutro', async () => {
    await abrirConversa('aluno', pagina('CONVERSA_SOMENTE_LEITURA'));
    expect(textos()).toContain(chatText['pt-BR'].somenteLeituraAssinatura.aluno);
    expect(textos()).not.toContain(chatText['pt-BR'].somenteLeituraTransicaoPiloto);
  });

  it('os textos da transição falam em contratar, não em vencimento ou renovação', () => {
    expect(chatText['pt-BR'].somenteLeituraTransicaoPiloto).toMatch(/modo de consulta.*contratar a Assinatura profissional/);
    expect(chatText['pt-BR'].somenteLeituraTransicaoPiloto).not.toMatch(/venc|renov/i);
    expect(chatText['en-US'].somenteLeituraTransicaoPiloto).toMatch(/read-only.*subscribe/);
    expect(chatText['en-US'].somenteLeituraTransicaoPiloto).not.toMatch(/expir|renew/i);
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s escolhe o texto pelo papel e pelo motivo', (locale) => {
    const text = chatText[locale];
    expect(textoSomenteLeitura(text, 'personal', undefined)).toBe(text.somenteLeitura);
    expect(textoSomenteLeitura(text, 'aluno', undefined)).toBe(text.somenteLeitura);
    expect(textoSomenteLeitura(text, 'personal', 'ASSINATURA_EM_CONSULTA')).toBe(text.somenteLeituraAssinatura.personal);
    expect(textoSomenteLeitura(text, 'personal', 'TRANSICAO_PILOTO_EM_CONSULTA')).toBe(text.somenteLeituraTransicaoPiloto);
    expect(textoSomenteLeitura(text, 'aluno', 'CONVERSA_SOMENTE_LEITURA')).toBe(text.somenteLeituraAssinatura.aluno);
    // Mesmo que o motivo da transição chegasse ao aluno por engano, ele não leria nada sobre o piloto ou a assinatura.
    expect(textoSomenteLeitura(text, 'aluno', 'TRANSICAO_PILOTO_EM_CONSULTA')).toBe(text.somenteLeituraAssinatura.aluno);
  });
});
