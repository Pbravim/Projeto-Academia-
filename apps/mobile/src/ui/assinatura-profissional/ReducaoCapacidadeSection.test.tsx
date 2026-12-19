import type { ConsultaReducaoCapacidade, VinculoNaReducaoCapacidade } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { ReducaoCapacidadeApi, ReducaoCapacidadeApiError } from '../../infrastructure/assinatura-profissional/ReducaoCapacidadeApi';

import { type ReducaoCapacidadeClient, ReducaoCapacidadeSection } from './ReducaoCapacidadeSection';
import { reducaoCapacidadeText } from './reducaoCapacidadeText';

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

const vinculo = (id: string, parcial: Partial<VinculoNaReducaoCapacidade> = {}): VinculoNaReducaoCapacidade => ({
  id, nome: `Aluno ${id}`, iniciadoEm: '2027-01-05T15:00:00.000Z', emConsulta: false, escolhido: false, ativoNoLimiteFuturo: true, ...parcial,
});
// Números deliberadamente fora da oferta real: a tela só pode exibir o que o servidor mandar.
const semReducao: ConsultaReducaoCapacidade = {
  limiteAlunosAtivos: 4, limiteFuturo: 4, reducaoEm: null, vinculosAtivos: 2, vinculosEmConsulta: 0, vinculos: [vinculo('a'), vinculo('b')],
};
const reduzida: ConsultaReducaoCapacidade = {
  limiteAlunosAtivos: 2, limiteFuturo: 2, reducaoEm: null, vinculosAtivos: 2, vinculosEmConsulta: 1,
  vinculos: [vinculo('a'), vinculo('b'), vinculo('c', { nome: null, emConsulta: true, ativoNoLimiteFuturo: false })],
};
const programada: ConsultaReducaoCapacidade = {
  limiteAlunosAtivos: 7, limiteFuturo: 2, reducaoEm: '2027-04-01T15:00:00.000Z', vinculosAtivos: 3, vinculosEmConsulta: 0,
  vinculos: [vinculo('a'), vinculo('b'), vinculo('c', { ativoNoLimiteFuturo: false })],
};
const comEscolhaDeC: ConsultaReducaoCapacidade = {
  ...programada, vinculos: [vinculo('a'), vinculo('b', { ativoNoLimiteFuturo: false }), vinculo('c', { escolhido: true })],
};

type Resposta = ConsultaReducaoCapacidade | { status: number; corpo?: object };
function servidor(...respostas: Resposta[]) {
  const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => {
    const resposta = respostas.shift()!;
    return 'status' in resposta
      ? new Response(resposta.corpo ? JSON.stringify(resposta.corpo) : 'falha', { status: resposta.status })
      : new Response(JSON.stringify(resposta), { status: 200 });
  });
  return { api: new ReducaoCapacidadeApi('https://api.test/api/v1', async () => 'token-de-teste', fetchFn as unknown as typeof fetch), fetchFn };
}

let tela: ReactTestRenderer | undefined;
async function abrir(api: ReducaoCapacidadeClient) {
  await act(async () => { tela = TestRenderer.create(<ReducaoCapacidadeSection api={api} />); });
  return tela!;
}
const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
const caixas = (r: ReactTestRenderer) => r.root.findAllByType('Pressable' as never).filter((no) => no.props.accessibilityRole === 'checkbox');
const caixa = (r: ReactTestRenderer, rotulo: string) => caixas(r).find((no) => no.props.accessibilityLabel === rotulo)!;
const botao = (r: ReactTestRenderer, rotulo: string) => r.root.findAllByType('Pressable' as never)
  .find((no) => no.props.accessibilityRole !== 'checkbox' && no.findAllByType('Text' as never).some((t) => t.props.children === rotulo))!;
const apertar = (no: ReactTestInstance) => act(async () => { await (no.props.onPress as () => unknown)(); });
const t = reducaoCapacidadeText['pt-BR'];
const dia = (iso: string, locale = 'pt-BR') => new Date(iso).toLocaleDateString(locale);

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('ReducaoCapacidadeSection', () => {
  it('sem redução aplicada nem programada, ou sem cadastro profissional, a seção não aparece', async () => {
    const { api, fetchFn } = servidor(semReducao);
    expect((await abrir(api)).toJSON()).toBeNull();
    expect(fetchFn).toHaveBeenCalledWith('https://api.test/api/v1/assinatura-profissional/reducao', {
      method: 'GET', headers: { Authorization: 'Bearer token-de-teste' },
    });
    act(() => { tela?.unmount(); });

    const semCadastro = servidor({ ...semReducao, limiteAlunosAtivos: null, limiteFuturo: null, vinculos: [] });
    expect((await abrir(semCadastro.api)).toJSON()).toBeNull();
  });

  it('mostra o resultado da redução: quantos vínculos estão em consulta, quais são e a prioridade de reativação', async () => {
    const r = await abrir(servidor(reduzida).api);

    expect(textos(r)).toEqual([
      t.titulo, t.emConsulta(1, 2), `${t.semNome} · ${t.situacaoEmConsulta}`, t.prioridade,
    ]);
    expect(textos(r).join(' ')).toContain('limite caiu para 2 vagas');
    expect(caixas(r)).toHaveLength(0);
  });

  it('mostra a capacidade futura com a data e a previsão de quem continua ativo', async () => {
    const r = await abrir(servidor(programada).api);

    expect(textos(r)).toEqual(expect.arrayContaining([
      `Capacidade futura: 2 vagas a partir de ${dia(programada.reducaoEm!)}.`, t.escolha(2), t.escolhidos(0, 2),
      `${t.desde(dia('2027-01-05T15:00:00.000Z'))} · ${t.continuaAtivo}`, `${t.desde(dia('2027-01-05T15:00:00.000Z'))} · ${t.passaParaConsulta}`,
    ]));
    expect(caixas(r).map((no) => no.props.accessibilityLabel)).toEqual(['Aluno a', 'Aluno b', 'Aluno c']);
    // Sem mudança na escolha, não há o que salvar.
    expect(botao(r, t.salvar).props.disabled).toBe(true);
  });

  it('quando todos os vínculos ativos cabem no novo limite, só informa a capacidade futura', async () => {
    const r = await abrir(servidor({ ...programada, limiteFuturo: 3, reducaoEm: null }).api);
    expect(textos(r)).toEqual([t.titulo, 'Capacidade futura: 3 vagas na próxima renovação.', t.semExcedente]);
    expect(caixas(r)).toHaveLength(0);
  });

  it('o personal escolhe quem continua ativo, até o novo limite, e a escolha vai ao servidor', async () => {
    const { api, fetchFn } = servidor(programada, comEscolhaDeC);
    const r = await abrir(api);

    await apertar(caixa(r, 'Aluno c'));
    expect(caixa(r, 'Aluno c').props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(textos(r)).toContain(t.escolhidos(1, 2));
    await apertar(caixa(r, 'Aluno a'));
    // Limite atingido: a caixa que sobra fica desabilitada; desmarcar libera de novo.
    expect(caixa(r, 'Aluno b').props).toMatchObject({ disabled: true, accessibilityState: { checked: false, disabled: true } });
    await apertar(caixa(r, 'Aluno a'));
    expect(caixa(r, 'Aluno b').props.disabled).toBe(false);

    await apertar(botao(r, t.salvar));

    expect(fetchFn).toHaveBeenLastCalledWith('https://api.test/api/v1/assinatura-profissional/reducao/escolha', {
      method: 'PUT', headers: { Authorization: 'Bearer token-de-teste', 'Content-Type': 'application/json' }, body: JSON.stringify({ vinculoIds: ['c'] }),
    });
    expect(textos(r)).toContain(t.salva);
    // A previsão exibida passa a ser a que o servidor devolveu.
    expect(caixa(r, 'Aluno b').findAllByType('Text' as never).map((no) => [no.props.children].flat().join('')).join(' ')).toContain(t.passaParaConsulta);
    expect(botao(r, t.salvar).props.disabled).toBe(true);
  });

  it.each([
    ['ESCOLHA_ACIMA_DO_LIMITE', t.recusa.ESCOLHA_ACIMA_DO_LIMITE],
    ['ESCOLHA_COM_VINCULO_INVALIDO', t.recusa.ESCOLHA_COM_VINCULO_INVALIDO],
  ] as const)('a recusa %s do servidor aparece com o motivo, e a lista é recarregada', async (code, mensagem) => {
    const { api, fetchFn } = servidor(programada, { status: 400, corpo: { statusCode: 400, code, message: 'recusada' } }, comEscolhaDeC);
    const r = await abrir(api);
    await apertar(caixa(r, 'Aluno a'));

    await apertar(botao(r, t.salvar));

    expect(textos(r)).toContain(mensagem);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(caixa(r, 'Aluno c').props.accessibilityState).toMatchObject({ checked: true });
    expect(caixa(r, 'Aluno a').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('falha ao salvar sem código conhecido mantém a escolha na tela para nova tentativa', async () => {
    const { api } = servidor(programada, { status: 500 }, { status: 400, corpo: { code: 'OUTRO' } });
    const r = await abrir(api);
    await apertar(caixa(r, 'Aluno b'));

    await apertar(botao(r, t.salvar));
    expect(textos(r)).toContain(t.erroSalvar);
    expect(caixa(r, 'Aluno b').props.accessibilityState).toMatchObject({ checked: true });
    expect(botao(r, t.salvar).props.disabled).toBe(false);

    await apertar(botao(r, t.salvar));
    expect(textos(r)).toContain(t.erroSalvar);
  });

  it.each([500, 404, 401])('falha %i na consulta, sem dado anterior, esconde a seção em vez de mostrar erro', async (status) => {
    const r = await abrir(servidor({ status }).api);
    expect(r.toJSON()).toBeNull();
  });

  it('falha ao recarregar depois de uma recusa mantém na tela o que o servidor já tinha informado', async () => {
    const r = await abrir(servidor(programada, { status: 400, corpo: { code: 'ESCOLHA_SEM_REDUCAO_PROGRAMADA' } }, { status: 503 }).api);
    await apertar(caixas(r)[0]);
    await apertar(botao(r, t.salvar));

    expect(textos(r)).toContain(t.recusa.ESCOLHA_SEM_REDUCAO_PROGRAMADA);
    expect(textos(r)).toContain(t.titulo);
    expect(caixas(r)).toHaveLength(3);
  });

  it('resposta que chega depois de a tela fechar é descartada', async () => {
    let responder!: (resposta: ConsultaReducaoCapacidade) => void;
    const api: ReducaoCapacidadeClient = {
      consultar: vi.fn().mockResolvedValueOnce(programada),
      escolher: vi.fn(() => new Promise<ConsultaReducaoCapacidade>((resolve) => { responder = resolve; })),
    };
    const r = await abrir(api);
    await apertar(caixa(r, 'Aluno a'));
    const salvando = apertar(botao(r, t.salvar));
    act(() => { r.unmount(); });
    tela = undefined;

    responder(comEscolhaDeC);
    await expect(salvando).resolves.toBeUndefined();
  });

  it('em inglês, usa os textos en-US e a data no formato do idioma', async () => {
    idioma.atual = 'en-US';
    const en = reducaoCapacidadeText['en-US'];
    const r = await abrir(servidor({ ...programada, vinculosEmConsulta: 2 }).api);
    expect(textos(r)).toEqual(expect.arrayContaining([
      en.titulo, en.emConsulta(2, 7), en.prioridade, `Future capacity: 2 slots starting ${dia(programada.reducaoEm!, 'en-US')}.`, en.escolha(2),
    ]));
    expect(en.emConsulta(1, 1)).toContain('1 slot.');
    expect(en.capacidadeFutura(1, null)).toBe('Future capacity: 1 slot at the next renewal.');
    expect(en.escolha(1)).toContain('up to 1 link ');
    expect(t.emConsulta(2, 1)).toContain('2 vínculos estão em modo de consulta porque o limite caiu para 1 vaga.');
    expect(t.escolha(1)).toContain('até 1 vínculo ');
  });
});

describe('ReducaoCapacidadeApi', () => {
  it('sessão expirada vira erro de autenticação; outras falhas trazem o status e o código conhecido', async () => {
    await expect(servidor({ status: 401 }).api.consultar()).rejects.toBeInstanceOf(NotAuthenticatedError);
    const erro = await servidor({ status: 400, corpo: { code: 'ESCOLHA_ACIMA_DO_LIMITE' } }).api.escolher(['a']).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ReducaoCapacidadeApiError);
    expect(erro).toMatchObject({ status: 400, code: 'ESCOLHA_ACIMA_DO_LIMITE' });
    // Corpo que não é JSON, ou código desconhecido, não inventa motivo.
    await expect(servidor({ status: 502 }).api.consultar()).rejects.toMatchObject({ status: 502, code: undefined });
    await expect(servidor({ status: 400, corpo: { code: 'OUTRO' } }).api.escolher([])).rejects.toMatchObject({ status: 400, code: undefined });
  });
});
