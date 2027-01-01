import type { PecaDivulgacao } from '@academia/contracts';
import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { PecasDivulgacaoAcompanhamento } from './PecasDivulgacaoAcompanhamento';

const compartilhar = vi.hoisted(() => vi.fn(async () => undefined));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({
  cardAlt: '#fff', error: '#b00', textPrimary: '#111', textSecondary: '#333', inputText: '#111', inputBg: '#fff', inputBorder: '#999', accentInk: '#060',
}) }));
vi.mock('expo-file-system', () => ({ File: class { uri = 'file:///cache/evolucao.svg'; write() {} delete() {} }, Paths: { cache: '/cache' } }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: compartilhar }));

const peca: PecaDivulgacao = {
  id: 'peca-uuid', criadaEm: '2026-01-01T00:00:00.000Z', revogadaEm: null,
  snapshot: { exercicio: 'Agachamento', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 25 }] },
  canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }, { nome: 'Site', estado: 'pendente', aceitoEm: null }],
};
const aprovado: PecaDivulgacao = { ...peca, canais: peca.canais.map((canal) => ({ ...canal, estado: 'aceito', aceitoEm: '2026-01-02T00:00:00.000Z' })) };
const revogada: PecaDivulgacao = { ...aprovado, revogadaEm: '2026-02-01T00:00:00.000Z' };
const montar = (fetchFn: typeof fetch) => new PrescricoesApi('https://example.test/api/v1', async () => 'titular-token', fetchFn);
let ui: ReactTestRenderer;

const textos = () => ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
const botao = (texto: string) => ui.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
  node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === texto));
async function tocar(texto: string) {
  const alvo = botao(texto);
  expect(alvo).toBeDefined();
  await act(async () => { await alvo!.props.onPress(); });
}
const mensagem = (texto: string) => ui.root.findAll((node) => String(node.type) === 'Text' && node.props.children === texto)[0]?.props;

describe('revogação da peça pelo aluno', () => {
  it('explica o efeito, permite cancelar, bloqueia toque duplo e só some a ação com o estado confirmado pelo servidor', async () => {
    let listagens = 0;
    let concluir!: (resposta: Response) => void;
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/aluno')) { listagens += 1; return Response.json([listagens > 1 ? revogada : aprovado]); }
      if (path.endsWith('/peca-uuid/revogacao')) {
        expect(options?.method).toBe('POST');
        expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer titular-token');
        return new Promise<Response>((resolver) => { concluir = resolver; });
      }
      throw new Error(`Rota inesperada: ${path}`);
    });
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={montar(fetchFn)} papel="aluno" />); });
    await tocar('Abrir · Divulgação para minha aprovação');
    await tocar('Revogar autorização');
    expect(textos().join(' ')).toMatch(/fecha todos os canais.*Cópias baixadas antes podem continuar fora do app/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await tocar('Cancelar');
    expect(botao('Confirmar revogação')).toBeUndefined();

    await tocar('Revogar autorização');
    let envio!: Promise<void>;
    await act(async () => { envio = botao('Confirmar revogação')!.props.onPress(); });
    expect(botao('Revogando…')?.props.disabled).toBe(true);
    expect(botao('Cancelar')?.props.disabled).toBe(true);
    expect(textos()).not.toContain('Autorização revogada.');
    await act(async () => { concluir(Response.json(revogada)); await envio; });
    expect(mensagem('Autorização revogada. O personal foi avisado.')).toMatchObject({ accessibilityLiveRegion: 'polite' });
    expect(listagens).toBe(2);
    expect(textos()).toContain('Autorização revogada.');
    expect(botao('Revogar autorização')).toBeUndefined();
    expect(fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/revogacao'))).toHaveLength(1);
    await act(async () => { ui.unmount(); });
  });

  it('anuncia a falha como alerta e mantém a peça revogável', async () => {
    const fetchFn = vi.fn<typeof fetch>(async (url) => String(url).endsWith('/revogacao')
      ? new Response(null, { status: 503 }) : Response.json([aprovado]));
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={montar(fetchFn)} papel="aluno" />); });
    await tocar('Abrir · Divulgação para minha aprovação');
    await tocar('Revogar autorização');
    await tocar('Confirmar revogação');
    expect(mensagem('Não foi possível revogar. Tente novamente.')).toMatchObject({ accessibilityRole: 'alert', accessibilityLiveRegion: 'assertive' });
    expect(botao('Confirmar revogação')?.props.disabled).toBe(false);
    expect(textos()).not.toContain('Autorização revogada.');
    await act(async () => { ui.unmount(); });
  });

  it('no personal, download recusado com 404 recarrega a lista e remove o botão; outras falhas só avisam', async () => {
    let listagens = 0;
    let status = 503;
    const fetchFn = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes('/arquivo')) return new Response(null, { status });
      listagens += 1;
      return Response.json([listagens > 1 && status === 404 ? revogada : aprovado]);
    });
    await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={montar(fetchFn)} papel="personal" />); });
    await tocar('Abrir · Minhas peças de divulgação');
    await tocar('Baixar · Instagram');
    expect(mensagem('Download indisponível. Tente novamente.')).toMatchObject({ accessibilityRole: 'alert' });
    expect(listagens).toBe(1);
    status = 404;
    await tocar('Baixar · Instagram');
    expect(mensagem('Esta peça não está mais autorizada para download.')).toMatchObject({ accessibilityRole: 'alert' });
    expect(listagens).toBe(2);
    expect(botao('Baixar · Instagram')).toBeUndefined();
    expect(textos()).toContain('Autorização revogada.');
    await act(async () => { ui.unmount(); });
  });
});
