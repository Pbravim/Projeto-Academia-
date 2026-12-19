import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssinaturaProfissionalSection } from './AssinaturaProfissionalSection';
import { AtendimentoProfissional } from './AtendimentoProfissional';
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

const semAssinatura: ConsultaAssinaturaProfissional = {
  estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null, limiteAlunosAtivos: 10, vinculosAtivos: 2,
  oferta: { moeda: 'BRL', periodicidade: 'mensal', assinatura: { precoCentavos: 12345, vagas: 7 }, blocoAdicional: { precoCentavos: 678, vagas: 3 } },
};
const vigenciaFim = '2027-03-01T15:00:00.000Z';
// Data-limite arbitrária: a tela só pode exibir a que o servidor mandar, sem somar dias por conta própria.
const toleranciaFim = '2027-03-12T15:00:00.000Z';
const vencida = { ...semAssinatura, estado: 'expirada', vigenciaInicio: '2027-02-01T15:00:00.000Z', vigenciaFim, toleranciaFim } as const;
const emTolerancia: ConsultaAssinaturaProfissional = { ...vencida, acesso: 'em-tolerancia' };
const emConsulta: ConsultaAssinaturaProfissional = { ...vencida, acesso: 'em-consulta' };
const vigente: ConsultaAssinaturaProfissional = { ...vencida, estado: 'ativa', vigenciaFim: '2027-04-01T15:00:00.000Z', acesso: 'vigente' };
const limite = (locale: string) => new Date(toleranciaFim).toLocaleDateString(locale);

function cliente(consulta: ConsultaAssinaturaProfissional, restaurada = consulta) {
  return { consultar: vi.fn(async () => consulta), restaurar: vi.fn(async () => restaurada) };
}

let tela: ReactTestRenderer | undefined;
async function abrir(no: ReactNode) {
  await act(async () => { tela = TestRenderer.create(<>{no}</>); });
  return tela!;
}
const alertas = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).filter((no) => no.props.accessibilityRole === 'alert')
  .map((no) => [no.props.children].flat().join(''));
const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
const botao = (r: ReactTestRenderer, rotulo: string) => r.root.findAllByType('Pressable' as never)
  .find((no) => no.findAllByType('Text' as never).some((t) => t.props.children === rotulo));
const area = (api: ReturnType<typeof cliente>) => (
  <AtendimentoProfissional assinatura={api} convites={createElement('FormularioConvite')} fichas={createElement('PublicarFicha')} />
);
const presentes = (r: ReactTestRenderer) => ({
  convites: r.root.findAllByType('FormularioConvite' as never).length === 1,
  fichas: r.root.findAllByType('PublicarFicha' as never).length === 1,
});

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('aviso do acesso na Assinatura profissional', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s avisa a tolerância com a data-limite informada pelo servidor', async (locale) => {
    idioma.atual = locale;
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(emTolerancia)} />);
    const aviso = assinaturaText[locale].aviso['em-tolerancia'](limite(locale));
    expect(textos(r)).toContain(aviso);
    expect(aviso).toContain(limite(locale));
    expect(alertas(r)).toContain(aviso);
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s avisa o modo de consulta com a data em que ele começou', async (locale) => {
    idioma.atual = locale;
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(emConsulta)} />);
    expect(textos(r)).toContain(assinaturaText[locale].aviso['em-consulta'](limite(locale)));
    expect(textos(r)).not.toContain(assinaturaText[locale].aviso['em-tolerancia'](limite(locale)));
  });

  it('os avisos em português nomeiam o prazo de tolerância e o modo de consulta, sem fixar o número de dias', () => {
    const { aviso } = assinaturaText['pt-BR'];
    expect(aviso['em-tolerancia']('DATA')).toMatch(/Prazo de tolerância.*DATA.*renovação/);
    expect(aviso['em-consulta']('DATA')).toMatch(/modo de consulta.*DATA.*renovação/);
    expect(aviso['em-tolerancia']('DATA') + aviso['em-consulta']('DATA')).not.toMatch(/\d/);
    expect(assinaturaText['en-US'].aviso['em-tolerancia']('DATE') + assinaturaText['en-US'].aviso['em-consulta']('DATE')).not.toMatch(/\d/);
  });

  it.each([['vigente', vigente], ['sem assinatura', semAssinatura]])('com acesso %s não mostra aviso', async (_caso, consulta) => {
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(consulta)} />);
    expect(alertas(r)).toHaveLength(0);
  });

  it('informa o acesso recebido a quem hospeda a seção, na consulta e na restauração', async () => {
    const onAcesso = vi.fn();
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(emConsulta, vigente)} onAcesso={onAcesso} />);
    expect(onAcesso).toHaveBeenLastCalledWith('em-consulta');
    await act(async () => { await botao(r, assinaturaText['pt-BR'].restaurar)!.props.onPress(); });
    expect(onAcesso).toHaveBeenLastCalledWith('vigente');
  });
});

describe('ações da área profissional sob a assinatura', () => {
  it('sem assinatura contratada (piloto), convites e fichas seguem disponíveis', async () => {
    const r = await abrir(area(cliente(semAssinatura)));
    expect(presentes(r)).toEqual({ convites: true, fichas: true });
  });

  it('com assinatura vigente, convites e fichas seguem disponíveis', async () => {
    const r = await abrir(area(cliente(vigente)));
    expect(presentes(r)).toEqual({ convites: true, fichas: true });
  });

  it.each(['pt-BR', 'en-US'] as const)('na tolerância (%s) o convite fica desabilitado com o motivo e a ficha continua', async (locale) => {
    idioma.atual = locale;
    const text = assinaturaText[locale];
    const r = await abrir(area(cliente(emTolerancia)));
    expect(presentes(r)).toEqual({ convites: false, fichas: true });
    expect(botao(r, text.acaoConvite)!.props.disabled).toBe(true);
    expect(textos(r)).toContain(text.motivoConvite['em-tolerancia']);
    expect(textos(r)).not.toContain(text.motivoFicha);
  });

  it.each(['pt-BR', 'en-US'] as const)('em consulta (%s) convite e ficha ficam desabilitados, cada um com o motivo', async (locale) => {
    idioma.atual = locale;
    const text = assinaturaText[locale];
    const r = await abrir(area(cliente(emConsulta)));
    expect(presentes(r)).toEqual({ convites: false, fichas: false });
    expect(botao(r, text.acaoConvite)!.props.disabled).toBe(true);
    expect(botao(r, text.acaoFicha)!.props.disabled).toBe(true);
    expect(textos(r)).toEqual(expect.arrayContaining([text.motivoConvite['em-consulta'], text.motivoFicha]));
    // Botão desabilitado não dispara nada.
    expect(botao(r, text.acaoFicha)!.props.onPress()).toBeUndefined();
  });

  it.each(['pt-BR', 'en-US'] as const)('em consulta (%s) a proposta de plano semanal aparece desabilitada com o motivo', async (locale) => {
    idioma.atual = locale;
    const text = assinaturaText[locale];
    const r = await abrir(area(cliente(emConsulta)));
    expect(botao(r, text.acaoPlano)!.props.disabled).toBe(true);
    expect(textos(r)).toContain(text.motivoPlano);
  });

  it('na tolerância a proposta de plano segue com a publicação de fichas, sem bloqueio', async () => {
    const r = await abrir(area(cliente(emTolerancia)));
    expect(botao(r, assinaturaText['pt-BR'].acaoPlano)).toBeUndefined();
    expect(textos(r)).not.toContain(assinaturaText['pt-BR'].motivoPlano);
  });

  it.each(['pt-BR', 'en-US'] as const)('quando a consulta falha (%s) avisa que o acesso não foi confirmado, sem travar as ações', async (locale) => {
    idioma.atual = locale;
    const text = assinaturaText[locale];
    const api = cliente(emConsulta);
    api.consultar.mockRejectedValueOnce(new Error('rede'));
    const r = await abrir(area(api));
    expect(alertas(r)).toEqual(expect.arrayContaining([text.erro, text.acessoNaoConfirmado]));
    expect(presentes(r)).toEqual({ convites: true, fichas: true });

    // Tentar de novo: a resposta chega, o aviso some e o acesso informado passa a valer.
    await act(async () => { await botao(r, text.tentar)!.props.onPress(); });
    expect(alertas(r)).not.toContain(text.acessoNaoConfirmado);
    expect(presentes(r)).toEqual({ convites: false, fichas: false });
  });

  it('com a consulta respondendo não há aviso de acesso não confirmado', async () => {
    const r = await abrir(area(cliente(vigente)));
    expect(alertas(r)).not.toContain(assinaturaText['pt-BR'].acessoNaoConfirmado);
  });

  it('a renovação restaurada reabilita as ações', async () => {
    const r = await abrir(area(cliente(emConsulta, vigente)));
    expect(presentes(r)).toEqual({ convites: false, fichas: false });
    await act(async () => { await botao(r, assinaturaText['pt-BR'].restaurar)!.props.onPress(); });
    expect(presentes(r)).toEqual({ convites: true, fichas: true });
  });

  it('sem cliente de assinatura, as ações aparecem como antes', async () => {
    const r = await abrir(<AtendimentoProfissional convites={createElement('FormularioConvite')} />);
    expect(presentes(r)).toEqual({ convites: true, fichas: false });
  });
});
