import { createElement, type ReactNode, useEffect } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LinkDeTreino } from './codigo/EntradaLinkTreino';
import type { CodigosTreinoDaAba } from './codigo/tipos';
import type { CicloDaAba } from './cicloDaAba';
import { TreinoFeature, type TreinoFeatureDependencies } from './TreinoFeature';

const estado = vi.hoisted(() => ({
  voltar: null as (() => boolean) | null,
  treinoSujo: false,
  importacao: { etapa: 'entrada', texto: '' },
}));

vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_e: string, ouvinte: () => boolean) => {
      estado.voltar = ouvinte;
      return { remove: () => {} };
    },
  },
}));
vi.mock('./hooks/usePlanoController', () => ({ usePlanoController: () => ({ reload: vi.fn() }) }));
vi.mock('./hooks/useTreinoListController', () => ({
  useTreinoListController: (_d: unknown, abrir: (t: unknown) => void) => ({ treinos: [], reload: vi.fn(), abrir }),
}));
vi.mock('./hooks/useTreinoDetailController', () => ({ useTreinoDetailController: () => ({}) }));
vi.mock('./hooks/useImportarTreinoController', () => ({
  useImportarTreinoController: () => ({ ...estado.importacao, analisarDocumento: vi.fn() }),
}));
vi.mock('./screens/TreinoListScreen', () => ({
  TreinoListScreen: (props: Record<string, unknown>) => createElement('Lista', props),
}));
vi.mock('./screens/TreinoDetailScreen', () => ({
  TreinoDetailScreen: (props: { registrarPendencias: (tem: (() => boolean) | null) => void }) => {
    useEffect(() => {
      props.registrarPendencias(() => estado.treinoSujo);
      return () => props.registrarPendencias(null);
    });
    return createElement('Detalhe');
  },
}));
vi.mock('./screens/ImportarTreinoScreen', () => ({
  ImportarTreinoScreen: (props: { onCancelar: () => void; campoCodigo?: ReactNode }) =>
    createElement('Importar', props, props.campoCodigo),
}));

const codigos: CodigosTreinoDaAba = {
  campo: (_onDocumento, codigoInicial) => createElement('Campo', { codigoInicial }),
  compartilhar: () => null,
  pergunta: (abrir, ficar) => createElement('Pergunta', { abrir, ficar }),
};
const dependencies = { list: {}, detail: {}, plano: {} } as TreinoFeatureDependencies;
const consumir = vi.fn();
const link: LinkDeTreino = { codigo: 'ABCDEF23', id: 1 };

async function montar(linkDeTreino?: LinkDeTreino, useCiclo?: () => CicloDaAba) {
  let r!: ReactTestRenderer;
  const tela = (atual?: LinkDeTreino) => createElement(TreinoFeature, {
    dependencies, onGoToSessao: vi.fn(), codigos, consumirLinkDeTreino: consumir, linkDeTreino: atual, useCiclo,
  });
  await act(async () => { r = TestRenderer.create(tela(linkDeTreino)); });
  const todos = (tipo: string) => r.root.findAll((n) => n.type === tipo);
  const no = (tipo: string) => r.root.find((n) => n.type === tipo);
  const chegar = async (novo: LinkDeTreino) => {
    await act(async () => { r.update(tela(novo)); });
    await act(async () => { r.update(tela()); });
  };
  const fazer = async (acao: () => void) => { await act(async () => { acao(); }); };
  return { no, todos, chegar, fazer };
}

const abrirDetalhe = (t: Awaited<ReturnType<typeof montar>>) => t.fazer(() => t.no('Lista').props.abrir({ id: 't1' }));

beforeEach(() => {
  vi.clearAllMocks();
  estado.treinoSujo = false;
  estado.importacao = { etapa: 'entrada', texto: '' };
});

describe('TreinoFeature — link de treino', () => {
  it('abre a importação com o código, consome o link e não o repete ao importar de novo', async () => {
    const t = await montar(link);
    expect(t.no('Campo').props.codigoInicial).toBe('ABCDEF23');
    expect(consumir).toHaveBeenCalledTimes(1);

    await t.fazer(() => t.no('Importar').props.onCancelar());
    await t.fazer(() => t.no('Lista').props.onImportar());
    expect(t.no('Campo').props.codigoInicial).toBeUndefined();
  });

  it('treino aberto sem alterações: abre direto', async () => {
    const t = await montar();
    await abrirDetalhe(t);
    await t.chegar(link);
    expect(t.todos('Importar')).toHaveLength(1);
    expect(t.todos('Pergunta')).toHaveLength(0);
  });

  it('treino com alterações: pergunta; ficar mantém a tela', async () => {
    const t = await montar();
    await abrirDetalhe(t);
    estado.treinoSujo = true;

    await t.chegar(link);
    expect(t.todos('Detalhe')).toHaveLength(1);
    await t.fazer(() => t.no('Pergunta').props.ficar());

    expect(t.todos('Pergunta')).toHaveLength(0);
    expect(t.todos('Detalhe')).toHaveLength(1);
  });

  it('confirmando, abre o link', async () => {
    const t = await montar();
    await abrirDetalhe(t);
    estado.treinoSujo = true;
    await t.chegar(link);
    await t.fazer(() => t.no('Pergunta').props.abrir());

    expect(t.no('Campo').props.codigoInicial).toBe('ABCDEF23');
    expect(t.todos('Pergunta')).toHaveLength(0);
  });

  it('revisão de importação em andamento: pergunta antes de recomeçar', async () => {
    estado.importacao = { etapa: 'revisao', texto: '{}' };
    const t = await montar();
    await t.fazer(() => t.no('Lista').props.onImportar());

    await t.chegar(link);
    expect(t.todos('Pergunta')).toHaveLength(1);
    expect(t.no('Campo').props.codigoInicial).toBeUndefined();

    await t.fazer(() => t.no('Pergunta').props.abrir());
    expect(t.no('Campo').props.codigoInicial).toBe('ABCDEF23');
  });

  it('editor do plano aberto: pergunta e, confirmando, fecha o editor', async () => {
    const fecharEditor = vi.fn();
    const ciclo = { resumo: null, editorAberto: true, abrirEditor: vi.fn(), fecharEditor, renderEditor: () => createElement('Editor') };
    const t = await montar(undefined, () => ciclo);

    await t.chegar(link);
    expect(t.todos('Editor')).toHaveLength(1);
    expect(fecharEditor).not.toHaveBeenCalled();
    await t.fazer(() => t.no('Pergunta').props.abrir());

    expect(fecharEditor).toHaveBeenCalled();
  });

  it('o botão voltar do Android continua fechando o que está aberto', async () => {
    const t = await montar();
    await abrirDetalhe(t);
    estado.treinoSujo = true;
    await t.fazer(() => { estado.voltar!(); });
    expect(t.todos('Lista')).toHaveLength(1);
  });
});
