import type { PecaDivulgacao, ResumoDoAcompanhamento } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { ConsultarResumoAcompanhamento } from './ConsultarResumoAcompanhamento';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const resumo: ResumoDoAcompanhamento = {
  treinosPrevistos: null, treinosRealizados: 2, ultimaSessao: null,
  evolucao: [{ exercicioId: 'ex-1', nome: 'Supino', cargas: [
    { sessaoId: 's1', concluidaEm: '2026-01-03T11:00:00.000Z', cargaMaximaKg: 20 },
    { sessaoId: 's2', concluidaEm: '2026-01-10T11:00:00.000Z', cargaMaximaKg: 30 },
  ] }],
};
const peca: PecaDivulgacao = {
  id: 'peca-1', criadaEm: '2026-01-11T00:00:00.000Z', revogadaEm: null,
  snapshot: { exercicio: 'Supino', inicio: '2026-01-03', fim: '2026-01-10', cargas: [
    { data: '2026-01-03', cargaMaximaKg: 20 }, { data: '2026-01-10', cargaMaximaKg: 30 },
  ] },
  canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }, { nome: 'Site', estado: 'pendente', aceitoEm: null }],
};

let ui: ReactTestRenderer;
afterEach(async () => { await act(async () => { ui?.unmount(); }); });

const textos = () => ui.root.findAll((node) => String(node.type) === 'Text').map(({ props }) =>
  [props.children].flat().join(''));
async function tocar(rotulo: string) {
  const botao = ui.root.findAll((node) => String(node.type) === 'Pressable').find((node) =>
    node.findAll((child) => String(child.type) === 'Text').some(({ props }) => props.children === rotulo));
  expect(botao).toBeDefined();
  await act(async () => { await botao!.props.onPress(); });
}
function preencher(rotulo: string, valor: string) {
  const campo = ui.root.findAll((node) => String(node.type) === 'TextInput').find(({ props }) => props.accessibilityLabel === rotulo);
  expect(campo).toBeDefined();
  act(() => { campo!.props.onChangeText(valor); });
}

describe('composição da peça a partir do resumo', () => {
  it('envia exercício, período e canais pelo cliente real e mostra a prévia congelada do servidor', async () => {
    const corpos: unknown[] = [];
    let falhar = true;
    const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/resumo')) return Response.json(resumo);
      if (path.endsWith('/pecas-divulgacao') && options?.method === 'POST') {
        corpos.push(JSON.parse(String(options.body)));
        if (falhar) { falhar = false; return new Response(null, { status: 503 }); }
        return Response.json(peca);
      }
      throw new Error(`Rota inesperada: ${path}`);
    });
    const api = new PrescricoesApi('https://example.test/api/v1', async () => 'token', fetchFn);
    await act(async () => { ui = TestRenderer.create(<ConsultarResumoAcompanhamento api={api} vinculoId="vinculo-1" nome="Aluna Fixture" pecasDivulgacao={api} />); });
    await tocar('Ver resumo do acompanhamento · Aluna Fixture');
    preencher('Canais propostos, separados por vírgula', ' Instagram , , Site ');
    await tocar('Criar prévia para aprovação');
    expect(textos()).toContain('Não foi possível criar a peça. Confira o período, exercício e canais e tente novamente.');
    await tocar('Tentar novamente');
    expect(corpos).toEqual([0, 1].map(() => ({
      vinculoId: 'vinculo-1', exercicioId: 'ex-1', inicio: '2026-01-03', fim: '2026-01-10', canais: ['Instagram', 'Site'],
    })));
    expect(textos()).toEqual(expect.arrayContaining([
      'Prévia congelada: Supino', '2026-01-03 – 2026-01-10', 'Aguardando aceite do aluno: Instagram', '2026-01-10 · 30 kg',
    ]));
  });
});
