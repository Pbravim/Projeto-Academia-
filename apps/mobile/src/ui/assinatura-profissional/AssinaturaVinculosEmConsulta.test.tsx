import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

// Números deliberadamente fora da oferta real: a tela só pode exibir o que o servidor mandar.
const consulta: ConsultaAssinaturaProfissional = {
  estado: 'ativa', vigenciaInicio: '2027-03-01T15:00:00.000Z', vigenciaFim: '2027-03-19T15:00:00.000Z',
  limiteAlunosAtivos: 15, vinculosAtivos: 17,
  oferta: { moeda: 'BRL', periodicidade: 'mensal', assinatura: { precoCentavos: 12345, vagas: 7 }, blocoAdicional: { precoCentavos: 678, vagas: 3 } },
};

let tela: ReactTestRenderer | undefined;
async function abrir(resposta: ConsultaAssinaturaProfissional) {
  const api = { consultar: vi.fn(async () => resposta), restaurar: vi.fn() };
  await act(async () => { tela = TestRenderer.create(<AssinaturaProfissionalSection api={api} />); });
  return tela!.root.findAllByType('Text' as never).map((no) => [no.props.children].flat().join(''));
}

afterEach(() => {
  act(() => { tela?.unmount(); });
  tela = undefined;
  idioma.atual = 'pt-BR';
});

describe('capacidade da assinatura com vínculos em modo de consulta', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s conta como ativos só os que ocupam vaga e diz quantos estão em consulta', async (locale) => {
    idioma.atual = locale;
    const t = assinaturaText[locale];
    const textos = await abrir({ ...consulta, vinculosEmConsulta: 2 });

    // O servidor conta 17 vínculos não encerrados; 2 estão em consulta: são 15 de 15, nunca "17 de 15".
    expect(textos).toContain(t.capacidade(15, 15));
    expect(textos).toContain(t.vinculosEmConsulta(2));
    expect(textos).not.toContain(t.capacidade(17, 15));
  });

  it('sem o campo (ninguém em consulta, ou servidor anterior) mostra o número do servidor e nenhum aviso', async () => {
    const t = assinaturaText['pt-BR'];
    const textos = await abrir({ ...consulta, limiteAlunosAtivos: 20 });

    expect(textos).toContain(t.capacidade(17, 20));
    expect(textos.some((texto) => /modo de consulta/.test(texto))).toBe(false);
  });

  it('o aviso concorda em número nos dois idiomas', () => {
    expect(assinaturaText['pt-BR'].vinculosEmConsulta(1)).toBe('1 vínculo está em modo de consulta e não ocupa vaga.');
    expect(assinaturaText['pt-BR'].vinculosEmConsulta(3)).toBe('3 vínculos estão em modo de consulta e não ocupam vaga.');
    expect(assinaturaText['en-US'].vinculosEmConsulta(1)).toBe('1 relationship is read-only and does not take a slot.');
    expect(assinaturaText['en-US'].vinculosEmConsulta(3)).toBe('3 relationships are read-only and do not take a slot.');
  });
});
