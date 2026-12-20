import type { PecaDivulgacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { PecasDivulgacaoAcompanhamento, textosPecasDivulgacao } from './PecasDivulgacaoAcompanhamento';
import { prescricaoText } from './prescricaoText';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const peca = (id: string, exercicio: string, emConsulta?: true): PecaDivulgacao => ({
  id, criadaEm: '2026-01-01T00:00:00.000Z', revogadaEm: null,
  snapshot: { exercicio, inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 25 }] },
  canais: [{ nome: 'Instagram', estado: 'aceito', aceitoEm: '2026-01-02T00:00:00.000Z' }],
  ...(emConsulta ? { emConsulta } : {}),
});

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

/** A API real do app: a lista vem de `listas` (uma por consulta) e a proposta de canal recebe `propor`. */
function servidor(listas: PecaDivulgacao[][], propor: () => Response) {
  let consulta = 0;
  const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/pecas-divulgacao/personal')) return Response.json(listas[Math.min(consulta++, listas.length - 1)]);
    if (path.endsWith('/canais') && options?.method === 'POST') return propor();
    throw new Error(`Rota inesperada: ${path}`);
  });
  return { fetchFn, api: new PrescricoesApi('https://example.test/api/v1', async () => 'token', fetchFn) };
}
const propostas = (fetchFn: ReturnType<typeof servidor>['fetchFn']) => fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/canais')).length;
const cartoes = () => ui!.root.findAll((node) => String(node.type) === 'TextInput');
const botoes = (rotulo: string) => ui!.root.findAll((node) => String(node.type) === 'Pressable').filter((node) =>
  node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === rotulo));
const textos = () => ui!.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
const alertas = () => ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert')
  .map(({ props }) => [props.children].flat().join(''));
async function abrir(api: PrescricoesApi, suspenso = false) {
  const texto = textosPecasDivulgacao[idioma.atual];
  await act(async () => { ui = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={api} papel="personal" suspenso={suspenso} />); });
  const abrirLista = botoes(`${texto.abrir} · ${texto.minhas}`)[0];
  await act(async () => { await abrirLista.props.onPress(); });
}

describe('propor canais com o vínculo da peça em modo de consulta', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s só a peça do vínculo em consulta fica sem propor, com o motivo do vínculo', async (locale) => {
    idioma.atual = locale;
    const texto = textosPecasDivulgacao[locale];
    const { api } = servidor([[peca('peca-1', 'Supino'), peca('peca-2', 'Agachamento', true)]], () => { throw new Error('não deveria propor'); });
    await abrir(api);

    const [livre, consultada] = cartoes();
    expect(livre.props.editable).toBe(true);
    expect(consultada.props.editable).toBe(false);
    await act(async () => { livre.props.onChangeText('TikTok'); consultada.props.onChangeText('TikTok'); });
    const [proporLivre, proporConsultada] = botoes(texto.enviarProposta);
    expect(proporLivre.props.disabled).toBeFalsy();
    expect(proporConsultada.props.disabled).toBe(true);
    expect(textos().filter((linha) => linha === texto.propostaSuspensaVinculo)).toHaveLength(1);
    expect(textos()).not.toContain(texto.propostaSuspensa);
    // Baixar o que o aluno já aprovou segue disponível nas duas.
    expect(botoes(`${texto.baixar} · Instagram`).map(({ props }) => Boolean(props.disabled))).toEqual([false, false]);
  });

  it('com a assinatura em consulta o motivo segue sendo o da assinatura, mesmo na peça de vínculo em consulta', async () => {
    const texto = textosPecasDivulgacao['pt-BR'];
    const { api } = servidor([[peca('peca-2', 'Agachamento', true)]], () => { throw new Error('não deveria propor'); });
    await abrir(api, true);

    expect(botoes(texto.enviarProposta)[0].props.disabled).toBe(true);
    expect(textos()).toContain(texto.propostaSuspensa);
    expect(textos()).not.toContain(texto.propostaSuspensaVinculo);
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s, se o servidor recusar com VINCULO_EM_CONSULTA (lista desatualizada), a tela diz o motivo próprio e recarrega', async (locale) => {
    idioma.atual = locale;
    const texto = textosPecasDivulgacao[locale];
    const { api, fetchFn } = servidor(
      [[peca('peca-1', 'Supino')], [peca('peca-1', 'Supino', true)]],
      () => Response.json({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' }, { status: 403 }),
    );
    await abrir(api);
    await act(async () => { cartoes()[0].props.onChangeText('TikTok'); });
    await act(async () => { await botoes(texto.enviarProposta)[0].props.onPress(); });

    expect(propostas(fetchFn)).toBe(1);
    expect(alertas()).toEqual([prescricaoText[locale].erroVinculoEmConsulta]);
    expect(textos()).not.toContain(texto.falhaEnviar);
    // A lista recarregada já traz a marca: a ação fica desabilitada, sem oferecer repetir.
    expect(botoes(texto.enviarProposta)[0].props.disabled).toBe(true);
    expect(textos()).toContain(texto.propostaSuspensaVinculo);
  });

  it('outra recusa segue com a mensagem comum de envio e sem recarregar a lista', async () => {
    const texto = textosPecasDivulgacao['pt-BR'];
    const { api, fetchFn } = servidor([[peca('peca-1', 'Supino')]], () => Response.json({ statusCode: 403, code: 'ASSINATURA_EM_CONSULTA' }, { status: 403 }));
    await abrir(api);
    await act(async () => { cartoes()[0].props.onChangeText('TikTok'); });
    await act(async () => { await botoes(texto.enviarProposta)[0].props.onPress(); });

    expect(alertas()).toEqual([texto.falhaEnviar]);
    expect(fetchFn.mock.calls.filter(([url]) => String(url).endsWith('/personal'))).toHaveLength(1);
  });
});
