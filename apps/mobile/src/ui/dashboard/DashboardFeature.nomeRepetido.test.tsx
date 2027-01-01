import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardFeature } from './DashboardFeature';

/** O cartão junta por nome: excluído e recriado com o mesmo nome, o treino de trás muda conforme as sessões saem. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({ BackHandler: { addEventListener: () => ({ remove: () => {} }) } }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', translate: (_l: string, chave: string) => chave }));
vi.mock('../shared/components/ExportFormatDialog', () => ({ ExportFormatDialog: () => null }));
vi.mock('./screens/DashboardScreen', () => ({ DashboardScreen: host('DashboardScreen') }));
vi.mock('./screens/GerenciarSessoesScreen', () => ({ GerenciarSessoesScreen: host('GerenciarSessoesScreen') }));
vi.mock('./screens/RecordesPessoaisScreen', () => ({ RecordesPessoaisScreen: () => null }));
vi.mock('./screens/TreinoEvolucaoScreen', () => ({ TreinoEvolucaoScreen: () => null }));

interface Linha { id: string; treinoId: string | null; nome: string }
let banco: Linha[];
/** Como o repositório: agrupa pelo nome, com o id do treino da sessão mais recente; as livres num grupo só, sem nome. */
const agrupar = () => {
  const grupos = new Map<string, { treinoId: string | null; treinoNome: string; sessoes: { id: string }[]; sessoesArquivadas: never[] }>();
  for (const { id, treinoId, nome } of banco) {
    const chave = treinoId === null ? '(livres)' : nome;
    const grupo = grupos.get(chave) ?? { treinoId, treinoNome: treinoId === null ? '' : nome, sessoes: [], sessoesArquivadas: [] };
    grupo.sessoes.push({ id });
    grupos.set(chave, grupo);
  }
  return [...grupos.values()];
};
const dependencies = {
  getDashboardStats: { execute: async () => ({ recordesPessoais: [], evolucaoPorTreino: agrupar() }) },
  deletarSessao: { execute: async (id: string) => { banco = banco.filter((s) => s.id !== id); } },
  logger: { error: () => {} },
} as unknown as Parameters<typeof DashboardFeature>[0]['dependencies'];

let r: ReactTestRenderer;
const no = (tipo: string) => r.root.find((n) => (n.type as unknown) === tipo);
const sessoesNaTela = () => (no('GerenciarSessoesScreen').props.sessoes as { id: string }[]).map((s) => s.id);
const gerenciar = async (treinoId: string | null, nome: string) => {
  await act(async () => { r = TestRenderer.create(createElement(DashboardFeature, { dependencies })); });
  await act(async () => { no('DashboardScreen').props.onGerenciarSessoes(treinoId, nome); });
};
const excluir = (id: string) => act(async () => { no('GerenciarSessoesScreen').props.onDeletar(id); });

describe('DashboardFeature: sessões de um nome que já foi de outro treino', () => {
  beforeEach(() => {
    banco = [
      { id: 'do-novo', treinoId: 'novo', nome: 'Treino A' }, { id: 'velha-2', treinoId: 'velho', nome: 'Treino A' },
      { id: 'livre', treinoId: null, nome: 'Treino A' }, { id: 'velha-1', treinoId: 'velho', nome: 'Treino A' },
    ];
  });

  it('excluída a única sessão do treino novo, as do antigo continuam na tela', async () => {
    await gerenciar('novo', 'Treino A');
    expect(sessoesNaTela()).toEqual(['do-novo', 'velha-2', 'velha-1']);
    await excluir('do-novo');
    expect(sessoesNaTela()).toEqual(['velha-2', 'velha-1']);
    await excluir('velha-2');
    await excluir('velha-1');
    expect(sessoesNaTela()).toEqual([]);
  });

  it('as sessões livres continuam à parte, mesmo com o nome de um treino', async () => {
    await gerenciar(null, 'Treino A');
    expect(sessoesNaTela()).toEqual(['livre']);
  });
});
