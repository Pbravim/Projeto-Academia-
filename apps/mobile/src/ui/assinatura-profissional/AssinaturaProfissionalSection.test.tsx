import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { AssinaturaProfissionalApi, AssinaturaProfissionalApiError } from '../../infrastructure/assinatura-profissional/AssinaturaProfissionalApi';

import { AssinaturaProfissionalSection } from './AssinaturaProfissionalSection';
import { assinaturaText } from './translations';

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
// Valores deliberadamente diferentes da oferta real: a tela só pode exibir o que o servidor mandar.
const oferta: ConsultaAssinaturaProfissional['oferta'] = {
  moeda: 'BRL', periodicidade: 'mensal',
  assinatura: { precoCentavos: 12345, vagas: 7 },
  blocoAdicional: { precoCentavos: 678, vagas: 3 },
};
const semAssinatura: ConsultaAssinaturaProfissional = {
  estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null, limiteAlunosAtivos: 7, vinculosAtivos: 2, oferta,
};
const ativa: ConsultaAssinaturaProfissional = {
  ...semAssinatura, estado: 'ativa', vigenciaInicio: '2027-03-01T15:00:00.000Z', vigenciaFim: '2027-03-19T15:00:00.000Z',
};

function servidor(...respostas: (ConsultaAssinaturaProfissional | number)[]) {
  const fetchFn = vi.fn(async () => {
    const resposta = respostas.shift()!;
    return typeof resposta === 'number'
      ? new Response('{}', { status: resposta })
      : new Response(JSON.stringify(resposta), { status: 200 });
  });
  return { fetchFn, api: new AssinaturaProfissionalApi(apiUrl, async () => 'token-de-teste', fetchFn as typeof fetch) };
}

let tela: ReactTestRenderer | undefined;
async function abrir(api: Pick<AssinaturaProfissionalApi, 'consultar' | 'restaurar'>) {
  await act(async () => { tela = TestRenderer.create(<AssinaturaProfissionalSection api={api} />); });
  return tela!;
}
const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
const botao = (r: ReactTestRenderer, rotulo: string) => r.root.findAllByType('Pressable' as never)
  .find((no) => no.findAllByType('Text' as never).some((t) => t.props.children === rotulo))!;
const apertar = (r: ReactTestRenderer, rotulo: string) => act(async () => { await botao(r, rotulo).props.onPress(); });

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('AssinaturaProfissionalSection', () => {
  it('exibe a vigência, a capacidade e os preços exatamente como o servidor informa', async () => {
    const { api, fetchFn } = servidor(ativa);
    const r = await abrir(api);
    const t = assinaturaText['pt-BR'];
    const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
    const preco = (centavos: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);

    expect(fetchFn).toHaveBeenCalledWith(`${apiUrl}/assinatura-profissional`, {
      method: 'GET', headers: { Authorization: 'Bearer token-de-teste' },
    });
    expect(textos(r)).toEqual([
      t.titulo,
      t.estado.ativa,
      t.vigencia(data(ativa.vigenciaInicio!), data(ativa.vigenciaFim!)),
      t.capacidade(2, 7),
      t.ofertaAssinatura(preco(12345), t.periodo.mensal, 7),
      t.ofertaAdicional(preco(678), t.periodo.mensal, 3),
      t.restaurar,
    ]);
    expect(textos(r).join(' ')).toContain('123,45');
    expect(textos(r).join(' ')).toContain('Alunos ativos: 2 de 7 vagas');
  });

  it('exibe os mesmos dados em en-US', async () => {
    idioma.atual = 'en-US';
    const r = await abrir(servidor(ativa).api);
    const tudo = textos(r).join(' | ');
    expect(tudo).toContain('Professional subscription');
    expect(tudo).toContain('Subscription active.');
    expect(tudo).toContain('Active students: 2 of 7 slots');
    expect(tudo).toContain('per month');
    expect(tudo).toContain('Restore access');
    expect(tudo).not.toMatch(/Assinatura|vagas|Restaurar/);
  });

  it('sem assinatura, não mostra vigência e oferece restaurar acesso', async () => {
    const r = await abrir(servidor(semAssinatura).api);
    const t = assinaturaText['pt-BR'];
    expect(textos(r)).toContain(t.estado['sem-assinatura']);
    expect(textos(r).some((linha) => linha.startsWith('Vigência'))).toBe(false);
    expect(botao(r, t.restaurar)).toBeDefined();
  });

  it('assinatura expirada mostra quando a vigência terminou', async () => {
    const r = await abrir(servidor({ ...ativa, estado: 'expirada' }).api);
    const t = assinaturaText['pt-BR'];
    expect(textos(r)).toContain(t.expirouEm(new Date(ativa.vigenciaFim!).toLocaleDateString('pt-BR')));
  });

  it('renovação cancelada continua exibindo a vigência adquirida, mesmo sem data de início', async () => {
    const r = await abrir(servidor({ ...ativa, estado: 'cancelada', vigenciaInicio: null }).api);
    const t = assinaturaText['pt-BR'];
    expect(textos(r)).toContain(t.estado.cancelada);
    expect(textos(r)).toContain(t.vigencia(null, new Date(ativa.vigenciaFim!).toLocaleDateString('pt-BR')));
  });

  it('conta sem limite de alunos ativos não mostra capacidade', async () => {
    const r = await abrir(servidor({ ...semAssinatura, limiteAlunosAtivos: null }).api);
    expect(textos(r).some((linha) => linha.startsWith('Alunos ativos'))).toBe(false);
  });

  it('restaurar acesso reconsulta o servidor e passa a exibir a vigência restaurada', async () => {
    const { api, fetchFn } = servidor(semAssinatura, ativa);
    const r = await abrir(api);
    const t = assinaturaText['pt-BR'];
    await apertar(r, t.restaurar);

    expect(fetchFn).toHaveBeenLastCalledWith(`${apiUrl}/assinatura-profissional/restauracao`, {
      method: 'POST', headers: { Authorization: 'Bearer token-de-teste' },
    });
    expect(textos(r)).toContain(t.estado.ativa);
    expect(textos(r)).toContain(t.restaurado);
  });

  it('avisa quando não há assinatura vigente para restaurar', async () => {
    const r = await abrir(servidor(semAssinatura, semAssinatura).api);
    const t = assinaturaText['pt-BR'];
    await apertar(r, t.restaurar);
    expect(textos(r)).toContain(t.nadaARestaurar);
  });

  it('desabilita o botão enquanto restaura e mantém os dados quando a restauração falha', async () => {
    let falhar!: (erro: Error) => void;
    const api = {
      consultar: vi.fn(async () => ativa),
      restaurar: vi.fn(() => new Promise<ConsultaAssinaturaProfissional>((_, rejeitar) => { falhar = rejeitar; })),
    };
    const r = await abrir(api);
    const t = assinaturaText['pt-BR'];
    act(() => { void botao(r, t.restaurar).props.onPress(); });
    expect(botao(r, t.restaurar).props.disabled).toBe(true);
    expect(textos(r)).toContain(t.restaurando);

    await act(async () => { falhar(new AssinaturaProfissionalApiError(503)); });
    expect(textos(r)).toContain(t.erroRestaurar);
    expect(textos(r)).toContain(t.estado.ativa);
    expect(botao(r, t.restaurar).props.disabled).toBe(false);
  });

  it('mostra erro com nova tentativa quando a consulta falha', async () => {
    const { api } = servidor(500, ativa);
    const r = await abrir(api);
    const t = assinaturaText['pt-BR'];
    expect(textos(r)).toEqual([t.erro, t.tentar]);
    await apertar(r, t.tentar);
    expect(textos(r)).toContain(t.estado.ativa);
  });

  it('descarta a restauração que termina depois de a seção trocar de conta', async () => {
    let concluir!: (c: ConsultaAssinaturaProfissional) => void;
    const antiga = {
      consultar: vi.fn(async () => semAssinatura),
      restaurar: vi.fn(() => new Promise<ConsultaAssinaturaProfissional>((ok) => { concluir = ok; })),
    };
    const nova = { consultar: vi.fn(async () => ({ ...semAssinatura, vinculosAtivos: 5 })), restaurar: vi.fn() };
    const r = await abrir(antiga);
    const t = assinaturaText['pt-BR'];
    act(() => { void botao(r, t.restaurar).props.onPress(); });
    await act(async () => { r.update(<AssinaturaProfissionalSection api={nova} />); });
    expect(textos(r)).toContain(t.capacidade(5, 7));

    await act(async () => { concluir(ativa); });
    expect(textos(r)).toContain(t.capacidade(5, 7));
    expect(textos(r)).toContain(t.estado['sem-assinatura']);
    expect(textos(r)).not.toContain(t.restaurado);
  });

  it('descarta também a falha de uma restauração antiga', async () => {
    let falhar!: (erro: Error) => void;
    const antiga = {
      consultar: vi.fn(async () => semAssinatura),
      restaurar: vi.fn(() => new Promise<ConsultaAssinaturaProfissional>((_, rejeitar) => { falhar = rejeitar; })),
    };
    const nova = { consultar: vi.fn(async () => ativa), restaurar: vi.fn() };
    const r = await abrir(antiga);
    const t = assinaturaText['pt-BR'];
    act(() => { void botao(r, t.restaurar).props.onPress(); });
    await act(async () => { r.update(<AssinaturaProfissionalSection api={nova} />); });
    await act(async () => { falhar(new AssinaturaProfissionalApiError(503)); });
    expect(textos(r)).not.toContain(t.erroRestaurar);
    expect(textos(r)).toContain(t.estado.ativa);
  });

  it('a restauração que termina depois da desmontagem não toca mais na tela', async () => {
    let concluir!: (c: ConsultaAssinaturaProfissional) => void;
    const api = {
      consultar: vi.fn(async () => semAssinatura),
      restaurar: vi.fn(() => new Promise<ConsultaAssinaturaProfissional>((ok) => { concluir = ok; })),
    };
    const r = await abrir(api);
    act(() => { void botao(r, assinaturaText['pt-BR'].restaurar).props.onPress(); });
    // Só depois de montar: o aviso de depreciação do react-test-renderer sai na primeira criação.
    const erros = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => { r.unmount(); });
    tela = undefined;
    await act(async () => { concluir(ativa); });
    expect(erros).not.toHaveBeenCalled();
    erros.mockRestore();
  });

  it('não atualiza a tela depois de desmontada', async () => {
    let responder!: (c: ConsultaAssinaturaProfissional) => void;
    const api = { consultar: vi.fn(() => new Promise<ConsultaAssinaturaProfissional>((ok) => { responder = ok; })), restaurar: vi.fn() };
    const r = await abrir(api);
    expect(textos(r)).toEqual([assinaturaText['pt-BR'].carregando]);
    act(() => { r.unmount(); });
    tela = undefined;
    await act(async () => { responder(ativa); });
    expect(api.consultar).toHaveBeenCalledTimes(1);
  });
});

describe('AssinaturaProfissionalApi', () => {
  it('trata 401 como sessão encerrada e demais falhas como erro com o status', async () => {
    await expect(servidor(401).api.consultar()).rejects.toBeInstanceOf(NotAuthenticatedError);
    await expect(servidor(503).api.restaurar()).rejects.toMatchObject({ status: 503 });
  });
});

describe('assinaturaText', () => {
  it('os dois idiomas têm as mesmas chaves e concordam em número', () => {
    const pt = assinaturaText['pt-BR'];
    const en = assinaturaText['en-US'];
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    expect(Object.keys(en.estado).sort()).toEqual(Object.keys(pt.estado).sort());
    expect(pt.capacidade(1, 1)).toBe('Alunos ativos: 1 de 1 vaga');
    expect(en.capacidade(0, 1)).toBe('Active students: 0 of 1 slot');
    expect(pt.ofertaAdicional('X', 'por mês', 1)).toBe('Bloco adicional de 1 vaga: X por mês.');
    expect(en.ofertaAssinatura('X', 'per month', 1)).toBe('Professional subscription: X per month, with 1 active student slot.');
    expect(en.ofertaAdicional('X', 'per month', 2)).toBe('Additional block of 2 slots: X per month.');
    expect(pt.ofertaAssinatura('X', 'por mês', 1)).toContain('1 vaga de');
    expect(en.vigencia(null, 'B')).toBe('Valid until B');
    expect(en.vigencia('A', 'B')).toBe('Term: A to B');
    expect(en.expirouEm('B')).toBe('Term ended on B');
  });
});
