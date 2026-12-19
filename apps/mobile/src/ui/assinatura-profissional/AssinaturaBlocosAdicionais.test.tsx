import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssinaturaProfissionalApi } from '../../infrastructure/assinatura-profissional/AssinaturaProfissionalApi';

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

// Valores deliberadamente diferentes da oferta real: a tela só pode exibir o que o servidor mandar.
const oferta: ConsultaAssinaturaProfissional['oferta'] = {
  moeda: 'BRL', periodicidade: 'mensal',
  assinatura: { precoCentavos: 12345, vagas: 7 },
  blocoAdicional: { precoCentavos: 678, vagas: 3 },
};
const semBlocos: ConsultaAssinaturaProfissional = {
  estado: 'ativa', vigenciaInicio: '2027-03-01T15:00:00.000Z', vigenciaFim: '2027-03-19T15:00:00.000Z', acesso: 'vigente',
  toleranciaFim: '2027-03-26T15:00:00.000Z', limiteAlunosAtivos: 7, vinculosAtivos: 2, capacidadeTotal: 7, blocosAdicionais: 0, oferta,
};
const comBlocos: ConsultaAssinaturaProfissional = { ...semBlocos, limiteAlunosAtivos: 13, capacidadeTotal: 13, blocosAdicionais: 2 };

function servidor(...respostas: ConsultaAssinaturaProfissional[]) {
  const fetchFn = vi.fn(async () => new Response(JSON.stringify(respostas.shift()), { status: 200 }));
  return new AssinaturaProfissionalApi('https://api.test/api/v1', async () => 'token-de-teste', fetchFn as typeof fetch);
}

let tela: ReactTestRenderer | undefined;
async function abrir(api: AssinaturaProfissionalApi) {
  await act(async () => { tela = TestRenderer.create(<AssinaturaProfissionalSection api={api} />); });
  return tela!;
}
const textos = (r: ReactTestRenderer) => r.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
const apertar = (r: ReactTestRenderer, rotulo: string) => act(async () => {
  await r.root.findAllByType('Pressable' as never)
    .find((no) => no.findAllByType('Text' as never).some((t) => t.props.children === rotulo))!.props.onPress();
});

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('AssinaturaProfissionalSection: blocos adicionais', () => {
  it('mostra a capacidade total, os blocos adicionais contratados e o preço do bloco que o servidor informa', async () => {
    const r = await abrir(servidor(comBlocos));
    const t = assinaturaText['pt-BR'];
    const preco = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(6.78);

    expect(textos(r)).toEqual(expect.arrayContaining([
      t.capacidade(2, 13),
      'Capacidade total da assinatura: 13 vagas',
      'Blocos adicionais contratados: 2',
      t.ofertaAdicional(preco, t.periodo.mensal, 3),
    ]));
    expect(textos(r).join(' ')).toContain('6,78');
    expect(textos(r).join(' ')).not.toContain('19,90');
  });

  it('assinatura sem adicionais mostra zero blocos contratados', async () => {
    const r = await abrir(servidor(semBlocos));
    expect(textos(r)).toEqual(expect.arrayContaining(['Capacidade total da assinatura: 7 vagas', 'Blocos adicionais contratados: 0']));
  });

  it('usa o singular para uma vaga', () => {
    expect(assinaturaText['pt-BR'].capacidadeTotal(1)).toBe('Capacidade total da assinatura: 1 vaga');
    expect(assinaturaText['en-US'].capacidadeTotal(1)).toBe('Total subscription capacity: 1 slot');
  });

  it('exibe os mesmos dados em en-US', async () => {
    idioma.atual = 'en-US';
    const tudo = textos(await abrir(servidor(comBlocos))).join(' | ');
    expect(tudo).toContain('Total subscription capacity: 13 slots');
    expect(tudo).toContain('Additional blocks purchased: 2');
    expect(tudo).not.toMatch(/Capacidade|Blocos|vagas/);
  });

  it('quem nunca assinou não vê capacidade da assinatura nem blocos', async () => {
    const semAssinatura: ConsultaAssinaturaProfissional = {
      estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null, limiteAlunosAtivos: 7, vinculosAtivos: 2, oferta,
    };
    const linhas = textos(await abrir(servidor(semAssinatura)));
    expect(linhas.some((linha) => linha.startsWith('Capacidade total') || linha.startsWith('Blocos adicionais'))).toBe(false);
  });

  it('restaurar acesso atualiza a capacidade e os blocos com o que o servidor devolver', async () => {
    const r = await abrir(servidor(semBlocos, comBlocos));
    await apertar(r, assinaturaText['pt-BR'].restaurar);
    expect(textos(r)).toEqual(expect.arrayContaining(['Capacidade total da assinatura: 13 vagas', 'Blocos adicionais contratados: 2']));
  });
});
