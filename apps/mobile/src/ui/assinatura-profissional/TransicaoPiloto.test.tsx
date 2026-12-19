import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssinaturaProfissionalSection } from './AssinaturaProfissionalSection';
import { AtendimentoProfissional } from './AtendimentoProfissional';
import { transicaoPilotoText } from './transicaoPilotoText';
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
// Data-limite arbitrária: a tela só pode exibir a que o servidor mandar, sem somar dias por conta própria.
const toleranciaFim = '2027-05-14T15:00:00.000Z';
const emTransicao: ConsultaAssinaturaProfissional = { ...semAssinatura, acesso: 'em-tolerancia', toleranciaFim, transicaoPiloto: true };
const aposTransicao: ConsultaAssinaturaProfissional = { ...emTransicao, acesso: 'em-consulta' };
const contratada: ConsultaAssinaturaProfissional = {
  ...semAssinatura, estado: 'ativa', vigenciaInicio: '2027-05-15T15:00:00.000Z', vigenciaFim: '2027-06-15T15:00:00.000Z',
  acesso: 'vigente', toleranciaFim: '2027-06-22T15:00:00.000Z',
};
/** Assinatura vencida, sem relação com o piloto: mesma data-limite, outra origem. */
const vencida: ConsultaAssinaturaProfissional = {
  ...semAssinatura, estado: 'expirada', vigenciaInicio: '2027-04-01T15:00:00.000Z', vigenciaFim: '2027-05-07T15:00:00.000Z',
  acesso: 'em-tolerancia', toleranciaFim,
};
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

describe('aviso da transição do piloto para a oferta pública', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s avisa a data-limite para contratar, informada pelo servidor', async (locale) => {
    idioma.atual = locale;
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(emTransicao)} />);
    const aviso = transicaoPilotoText[locale].aviso['em-tolerancia'](limite(locale));
    expect(aviso).toContain(limite(locale));
    expect(alertas(r)).toEqual([aviso]);
    // Não é uma assinatura vencida: o aviso de renovação não aparece.
    expect(textos(r)).not.toContain(assinaturaText[locale].aviso['em-tolerancia'](limite(locale)));
    expect(textos(r)).toContain(assinaturaText[locale].estado['sem-assinatura']);
  });

  it.each(['pt-BR', 'en-US'] as const)('em %s, depois do prazo, avisa o modo de consulta até a contratação', async (locale) => {
    idioma.atual = locale;
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(aposTransicao)} />);
    expect(alertas(r)).toEqual([transicaoPilotoText[locale].aviso['em-consulta'](limite(locale))]);
  });

  it('os textos falam em contratar, não em vencimento ou renovação, e não fixam o número de dias', () => {
    const pt = transicaoPilotoText['pt-BR'];
    const en = transicaoPilotoText['en-US'];
    expect(pt.aviso['em-tolerancia']('DATA')).toMatch(/piloto.*DATA.*alunos atuais/);
    expect(pt.aviso['em-consulta']('DATA')).toMatch(/modo de consulta.*DATA/);
    expect(en.aviso['em-tolerancia']('DATE')).toMatch(/pilot.*DATE.*current students/);
    expect(en.aviso['em-consulta']('DATE')).toMatch(/read-only.*DATE/);
    const tudoPt = JSON.stringify([pt.aviso['em-tolerancia']('DATA'), pt.aviso['em-consulta']('DATA'), pt.motivoConvite, pt.motivoFicha, pt.motivoPlano]);
    const tudoEn = JSON.stringify([en.aviso['em-tolerancia']('DATE'), en.aviso['em-consulta']('DATE'), en.motivoConvite, en.motivoFicha, en.motivoPlano]);
    expect(tudoPt).toMatch(/contrat|assin/i);
    expect(tudoPt).not.toMatch(/venc|renov|\d/i);
    expect(tudoEn).toMatch(/subscri/i);
    expect(tudoEn).not.toMatch(/expir|renew|\d/i);
  });

  it('assinatura vencida, fora do piloto, mantém o aviso de renovação', async () => {
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(vencida)} />);
    expect(alertas(r)).toEqual([assinaturaText['pt-BR'].aviso['em-tolerancia'](limite('pt-BR'))]);
  });

  it('informa a quem hospeda a seção se o acesso vem da transição, na consulta e na restauração', async () => {
    const onTransicaoPiloto = vi.fn();
    const onAcesso = vi.fn();
    const r = await abrir(<AssinaturaProfissionalSection api={cliente(aposTransicao, contratada)} onAcesso={onAcesso} onTransicaoPiloto={onTransicaoPiloto} />);
    expect(onAcesso).toHaveBeenLastCalledWith('em-consulta');
    expect(onTransicaoPiloto).toHaveBeenLastCalledWith(true);
    await act(async () => { await botao(r, assinaturaText['pt-BR'].restaurar)!.props.onPress(); });
    expect(onAcesso).toHaveBeenLastCalledWith('vigente');
    expect(onTransicaoPiloto).toHaveBeenLastCalledWith(false);
    expect(alertas(r)).toHaveLength(0);
  });
});

describe('ações da área profissional na transição do piloto', () => {
  it.each(['pt-BR', 'en-US'] as const)('na transição (%s) o convite fica desabilitado pedindo a contratação e a ficha continua', async (locale) => {
    idioma.atual = locale;
    const r = await abrir(area(cliente(emTransicao)));
    expect(presentes(r)).toEqual({ convites: false, fichas: true });
    expect(botao(r, assinaturaText[locale].acaoConvite)!.props.disabled).toBe(true);
    expect(textos(r)).toContain(transicaoPilotoText[locale].motivoConvite['em-tolerancia']);
    expect(textos(r)).not.toContain(assinaturaText[locale].motivoConvite['em-tolerancia']);
  });

  it.each(['pt-BR', 'en-US'] as const)('depois do prazo (%s) convite, ficha e plano ficam desabilitados com o motivo da transição', async (locale) => {
    idioma.atual = locale;
    const piloto = transicaoPilotoText[locale];
    const r = await abrir(area(cliente(aposTransicao)));
    expect(presentes(r)).toEqual({ convites: false, fichas: false });
    for (const acao of [assinaturaText[locale].acaoConvite, assinaturaText[locale].acaoFicha, assinaturaText[locale].acaoPlano]) {
      expect(botao(r, acao)!.props.disabled).toBe(true);
    }
    expect(textos(r)).toEqual(expect.arrayContaining([piloto.motivoConvite['em-consulta'], piloto.motivoFicha, piloto.motivoPlano]));
    expect(textos(r)).not.toContain(assinaturaText[locale].motivoFicha);
  });

  it('assinatura vencida, fora do piloto, mantém os motivos de renovação', async () => {
    const r = await abrir(area(cliente(vencida)));
    expect(textos(r)).toContain(assinaturaText['pt-BR'].motivoConvite['em-tolerancia']);
  });

  it('a contratação restaurada reabilita as ações', async () => {
    const r = await abrir(area(cliente(aposTransicao, contratada)));
    expect(presentes(r)).toEqual({ convites: false, fichas: false });
    await act(async () => { await botao(r, assinaturaText['pt-BR'].restaurar)!.props.onPress(); });
    expect(presentes(r)).toEqual({ convites: true, fichas: true });
  });
});
