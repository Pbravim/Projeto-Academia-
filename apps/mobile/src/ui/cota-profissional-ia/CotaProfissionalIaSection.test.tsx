import type { ConsultaCotaProfissionalIa } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { CotaProfissionalIaApi, CotaProfissionalIaApiError } from '../../infrastructure/cota-profissional-ia/CotaProfissionalIaApi';

import { type CotaProfissionalIaClient, CotaProfissionalIaSection } from './CotaProfissionalIaSection';
import { cotaIaText } from './translations';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_, key) => String(key) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));

const apiUrl = 'https://api.test/api/v1';
// Valores deliberadamente diferentes da cota real: a tela só pode exibir o que o servidor mandar.
const comCredito: ConsultaCotaProfissionalIa = {
  recusa: null, creditosPorPeriodo: 37, saldo: 22,
  periodoFim: '2027-03-19T15:00:00.000Z', proximaRenovacao: '2027-03-19T15:00:00.000Z',
};
const semAssinatura: ConsultaCotaProfissionalIa = {
  recusa: 'sem-assinatura-vigente', creditosPorPeriodo: 37, saldo: 0, periodoFim: null, proximaRenovacao: null,
};

function servidor(...respostas: (ConsultaCotaProfissionalIa | number)[]) {
  const fetchFn = vi.fn(async () => {
    const resposta = respostas.shift()!;
    return typeof resposta === 'number'
      ? new Response('{}', { status: resposta })
      : new Response(JSON.stringify(resposta), { status: 200 });
  });
  return { fetchFn, api: new CotaProfissionalIaApi(apiUrl, async () => 'token-de-teste', fetchFn as typeof fetch) };
}

let tela: ReactTestRenderer | undefined;
async function abrir(api: CotaProfissionalIaClient) {
  await act(async () => { tela = TestRenderer.create(<CotaProfissionalIaSection api={api} />); });
  return tela!;
}
const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
const botao = (r: ReactTestRenderer, rotulo: string) => r.root.findAllByType('Pressable' as never)
  .find((no) => no.findAllByType('Text' as never).some((t) => t.props.children === rotulo))!;
const dia = (iso: string, locale = 'pt-BR') => new Date(iso).toLocaleDateString(locale);

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('CotaProfissionalIaSection', () => {
  it('exibe o saldo e a data da próxima renovação exatamente como o servidor informa', async () => {
    const { api, fetchFn } = servidor(comCredito);
    const r = await abrir(api);
    const t = cotaIaText['pt-BR'];

    expect(fetchFn).toHaveBeenCalledWith(`${apiUrl}/assinatura-profissional/cota-ia`, {
      method: 'GET', headers: { Authorization: 'Bearer token-de-teste' },
    });
    expect(textos(r)).toEqual([t.titulo, t.saldo(22, 37), t.renovaEm(dia(comCredito.proximaRenovacao!)), t.uso]);
    expect(textos(r).join(' ')).toContain('22 de 37 créditos disponíveis');
    expect(textos(r).join(' ')).toContain(`renova em ${dia(comCredito.proximaRenovacao!)}`);
  });

  it('exibe os mesmos dados em en-US', async () => {
    idioma.atual = 'en-US';
    const r = await abrir(servidor(comCredito).api);
    const tudo = textos(r).join(' | ');
    expect(tudo).toContain('AI credits');
    expect(tudo).toContain('22 of 37 credits available');
    expect(tudo).toContain(`renews on ${dia(comCredito.proximaRenovacao!, 'en-US')}`);
    expect(tudo).not.toMatch(/Créditos|créditos|renova em|período/);
  });

  it('as duas línguas têm as mesmas chaves e nenhuma repete o texto da outra', () => {
    const [pt, en] = [cotaIaText['pt-BR'], cotaIaText['en-US']];
    expect(Object.keys(en)).toEqual(Object.keys(pt));
    expect(Object.keys(en.recusa)).toEqual(Object.keys(pt.recusa));
    expect(en.saldo(1, 1)).toBe('1 of 1 credit available in this period.');
    expect(pt.saldo(1, 1)).toBe('1 de 1 crédito disponível neste período.');
    expect(en.valeAte('x')).not.toBe(pt.valeAte('x'));
    expect(en.recusa['sem-credito']).not.toBe(pt.recusa['sem-credito']);
  });

  it('sem assinatura vigente, explica o motivo e não mostra saldo nem renovação', async () => {
    const r = await abrir(servidor(semAssinatura).api);
    const t = cotaIaText['pt-BR'];
    expect(textos(r)).toEqual([t.titulo, t.recusa['sem-assinatura-vigente'], t.uso]);
  });

  it('com a cota esgotada, mostra o saldo zerado, o motivo e quando renova', async () => {
    const r = await abrir(servidor({ ...comCredito, recusa: 'sem-credito', saldo: 0 }).api);
    const t = cotaIaText['pt-BR'];
    expect(textos(r)).toEqual([t.titulo, t.saldo(0, 37), t.recusa['sem-credito'], t.renovaEm(dia(comCredito.proximaRenovacao!)), t.uso]);
  });

  it('com a renovação cancelada, mostra até quando os créditos valem em vez da renovação', async () => {
    const r = await abrir(servidor({ ...comCredito, proximaRenovacao: null }).api);
    const t = cotaIaText['pt-BR'];
    expect(textos(r)).toEqual([t.titulo, t.saldo(22, 37), t.valeAte(dia(comCredito.periodoFim!)), t.uso]);
  });

  it('mostra carregando enquanto o servidor não responde', async () => {
    const r = await abrir({ consultar: () => new Promise<ConsultaCotaProfissionalIa>(() => undefined) });
    expect(textos(r)).toEqual([cotaIaText['pt-BR'].carregando]);
  });

  it('na falha, avisa e tenta de novo quando o personal pede', async () => {
    const { api, fetchFn } = servidor(500, comCredito);
    const r = await abrir(api);
    const t = cotaIaText['pt-BR'];
    expect(textos(r)).toEqual([t.erro, t.tentar]);

    await act(async () => { await botao(r, t.tentar).props.onPress(); });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(textos(r)).toContain(t.saldo(22, 37));
  });

  it('descarta a resposta que chega depois de a seção ser desmontada', async () => {
    let responder!: (consulta: ConsultaCotaProfissionalIa) => void;
    const r = await abrir({ consultar: () => new Promise<ConsultaCotaProfissionalIa>((resolve) => { responder = resolve; }) });
    const erros = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => { r.unmount(); });
    tela = undefined;
    await act(async () => { responder(comCredito); });
    expect(erros).not.toHaveBeenCalled();
    erros.mockRestore();
  });
});

describe('CotaProfissionalIaApi', () => {
  it('sessão expirada vira erro de autenticação; outra falha leva o status', async () => {
    await expect(servidor(401).api.consultar()).rejects.toBeInstanceOf(NotAuthenticatedError);
    const falha = await servidor(503).api.consultar().catch((erro: unknown) => erro);
    expect(falha).toBeInstanceOf(CotaProfissionalIaApiError);
    expect(falha).toMatchObject({ status: 503 });
  });
});
