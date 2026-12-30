import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { type CicloDaSemana, CicloDaSemanaContext } from '../../shared/cicloDaSemana';

import { CicloSemanaCard } from './CicloSemanaCard';
import { MetaDaSemana, textoDaMeta } from './MetaDaSemana';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({ View: host('View'), Text: host('Text'), StyleSheet: { create: (s: unknown) => s } }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('../../shared/i18n/formatters', () => ({ formatNumber: (n: number) => String(n).replace('.', ',') }));

const ciclo: CicloDaSemana = {
  titulo: 'Semana 2 de 4', bloco: 'Acumulação', detalhe: 'Hipertrofia · Dupla progressão',
  linha: 'Semana 2 de 4 · Acumulação', progresso: 0.4, rodape: 'Semana 2 de 5 do ciclo',
};

async function render(elemento: ReactNode, valor: CicloDaSemana | null) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(CicloDaSemanaContext.Provider, { value: valor }, elemento));
  });
  return renderer;
}
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);

describe('CicloSemanaCard', () => {
  it('sem ciclo, não aparece', async () => {
    const r = await render(createElement(CicloSemanaCard), null);
    expect(r.toJSON()).toBeNull();
  });

  it('mostra a semana, o bloco, o objetivo e a barra do ciclo', async () => {
    const r = await render(createElement(CicloSemanaCard), ciclo);
    expect(textos(r)).toEqual(['Semana 2 de 4', 'Acumulação', 'Hipertrofia · Dupla progressão', 'Semana 2 de 5 do ciclo']);
    const barra = r.root.findAll((n) => (n.type as unknown) === 'View').map((n) => n.props.style).flat().find((s) => s && s.width);
    expect(barra).toEqual({ width: '40%' });
  });

  it('ciclo sem total não desenha a barra nem o rodapé', async () => {
    const r = await render(createElement(CicloSemanaCard), { ...ciclo, progresso: null, rodape: null });
    expect(textos(r)).toEqual(['Semana 2 de 4', 'Acumulação', 'Hipertrofia · Dupla progressão']);
  });
});

describe('MetaDaSemana', () => {
  const meta = (over = {}) => createElement(MetaDaSemana, { series: 3, repeticoes: 10, cargaKg: 22.5, locale: 'pt-BR', ...over });

  it('para quem periodiza, mostra a meta da ficha e a semana do ciclo', async () => {
    const r = await render(meta(), ciclo);
    expect(textos(r)).toEqual(['plano.sessao.metaDaSemana', '3 × 10 · 22,5 kg', 'Semana 2 de 4 · Acumulação']);
  });

  it('sem ciclo, ou sem meta na ficha, não aparece', async () => {
    expect((await render(meta(), null)).toJSON()).toBeNull();
    expect((await render(meta({ series: null, repeticoes: null }), ciclo)).toJSON()).toBeNull();
  });

  it('textoDaMeta lida com ficha incompleta', () => {
    expect(textoDaMeta(3, 10, null, 'pt-BR')).toBe('3 × 10');
    expect(textoDaMeta(3, 10, 0, 'pt-BR')).toBe('3 × 10');
    expect(textoDaMeta(3, null, 20, 'pt-BR')).toBe('3 × · 20 kg');
    expect(textoDaMeta(null, 12, null, 'pt-BR')).toBe('× 12');
    expect(textoDaMeta(null, null, 40, 'pt-BR')).toBeNull();
  });
});
