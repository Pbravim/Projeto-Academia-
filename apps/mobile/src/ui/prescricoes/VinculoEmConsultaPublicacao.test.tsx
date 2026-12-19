import type { ResumoDoAcompanhamento, VinculoPublicavel } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { ConsultarResumoAcompanhamento } from './ConsultarResumoAcompanhamento';
import { prescricaoText } from './prescricaoText';
import { PublicarPrescricao } from './PublicarPrescricao';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const resumo: ResumoDoAcompanhamento = {
  treinosPrevistos: null, treinosRealizados: 2, ultimaSessao: null,
  evolucao: [{ exercicioId: 'ex-1', nome: 'Supino', cargas: [
    { sessaoId: 's1', concluidaEm: '2026-01-03T11:00:00.000Z', cargaMaximaKg: 20 },
    { sessaoId: 's2', concluidaEm: '2026-01-10T11:00:00.000Z', cargaMaximaKg: 30 },
  ] }],
};
const aluno = (id: string, nome: string, emConsulta?: true): VinculoPublicavel => ({
  id, aluno: { nome } as VinculoPublicavel['aluno'], emailAluno: `${id}@example.test`, ...(emConsulta ? { emConsulta } : {}),
});

let ui: ReactTestRenderer;
afterEach(async () => {
  await act(async () => { ui?.unmount(); });
  idioma.atual = 'pt-BR';
});

const textos = () => ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) => [props.children].flat().join(''));
const botao = (rotulo: string) => ui.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
  node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === rotulo));
async function tocar(rotulo: string) {
  expect(botao(rotulo), rotulo).toBeDefined();
  await act(async () => { await botao(rotulo)!.props.onPress(); });
}

describe('publicar ficha com vínculo em modo de consulta', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s o vínculo em consulta aparece marcado e não pode ser escolhido', async (locale) => {
    idioma.atual = locale;
    const texto = prescricaoText[locale];
    const api = { vinculosPublicaveis: vi.fn(async () => [aluno('v-1', 'Ana'), aluno('v-2', 'Bia', true)]) } as unknown as PrescricoesApi;
    await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api} />); });
    await tocar(texto.publicar);

    expect(botao('Ana · v-1@example.test')!.props.disabled).toBeFalsy();
    expect(botao(`Bia · v-2@example.test · ${texto.alunoEmConsulta}`)!.props.disabled).toBe(true);
    expect(textos()).toContain(texto.avisoAlunosEmConsulta);
  });

  it('sem vínculo em consulta a lista segue como antes, sem aviso', async () => {
    const api = { vinculosPublicaveis: vi.fn(async () => [aluno('v-1', 'Ana')]) } as unknown as PrescricoesApi;
    await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api} />); });
    await tocar(prescricaoText['pt-BR'].publicar);

    expect(botao('Ana · v-1@example.test')!.props.disabled).toBeFalsy();
    expect(textos()).not.toContain(prescricaoText['pt-BR'].avisoAlunosEmConsulta);
  });
});

describe('peça de divulgação com vínculo em modo de consulta', () => {
  function servidor(criar: () => Response) {
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/resumo')) return Response.json(resumo);
      if (path.endsWith('/pecas-divulgacao') && options?.method === 'POST') return criar();
      throw new Error(`Rota inesperada: ${path}`);
    });
    return new PrescricoesApi('https://example.test/api/v1', async () => 'token', fetchFn);
  }
  const texto = prescricaoText['pt-BR'];

  it('o vínculo marcado em consulta não oferece criar peça, e o motivo é o do vínculo', async () => {
    const api = servidor(() => { throw new Error('não deveria criar'); });
    await act(async () => {
      ui = TestRenderer.create(
        <ConsultarResumoAcompanhamento api={api} vinculoId="vinculo-1" nome="Aluna Fixture" pecasDivulgacao={api} suspenso="vinculo-em-consulta" />,
      );
    });
    await tocar('Ver resumo do acompanhamento · Aluna Fixture');

    expect(botao(texto.criarPeca)!.props.disabled).toBe(true);
    expect(textos()).toContain(texto.pecaSuspensaVinculo);
    expect(textos()).not.toContain(texto.pecaSuspensaAssinatura);
  });

  it('com a assinatura em consulta o motivo segue sendo o da assinatura', async () => {
    const api = servidor(() => { throw new Error('não deveria criar'); });
    await act(async () => {
      ui = TestRenderer.create(<ConsultarResumoAcompanhamento api={api} vinculoId="vinculo-1" nome="Aluna Fixture" pecasDivulgacao={api} suspenso />);
    });
    await tocar('Ver resumo do acompanhamento · Aluna Fixture');

    expect(botao(texto.criarPeca)!.props.disabled).toBe(true);
    expect(textos()).toContain(texto.pecaSuspensaAssinatura);
  });

  it('se o servidor recusar com VINCULO_EM_CONSULTA (lista desatualizada), a tela diz o motivo próprio, sem oferecer repetir', async () => {
    const api = servidor(() => Response.json({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' }, { status: 403 }));
    await act(async () => {
      ui = TestRenderer.create(<ConsultarResumoAcompanhamento api={api} vinculoId="vinculo-1" nome="Aluna Fixture" pecasDivulgacao={api} />);
    });
    await tocar('Ver resumo do acompanhamento · Aluna Fixture');
    await tocar(texto.criarPeca);

    expect(textos()).toContain(texto.erroVinculoEmConsulta);
    expect(textos()).not.toContain(texto.erroCriarPeca);
  });
});
