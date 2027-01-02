import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { DiasConectados } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { PlanoPickerModal } from './PlanoPickerModal';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'), ScrollView: host('ScrollView'),
  Animated: { View: host('AnimatedView'), Value: class { setValue = vi.fn(); } },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/components/FaixaDaBarraDoSistema', () => ({ FaixaDaBarraDoSistema: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (chave: string) => chave.split('.').reduce<unknown>((no, parte) => (no as Record<string, unknown>)[parte], ptBR),
}));

const treinos = [
  { id: 't1', name: 'Treino A', objetivo: null },
  { id: 't2', name: 'Treino B', objetivo: null },
] as TreinoPrimitives[];

const descanso: DiasConectados = { ter: { dia: 'ter', prescricaoId: null, nome: null } };
const comFicha: DiasConectados = { ter: { dia: 'ter', prescricaoId: 'f1', nome: 'Ficha do personal' } };

async function abrir(opcoes: { treinoAtualId?: string | null; diasConectados?: DiasConectados } = {}) {
  const onSelect = vi.fn(async () => {});
  const onClose = vi.fn();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<PlanoPickerModal dia="ter" treinos={treinos} treinosVazios={new Set()}
      treinoAtualId={opcoes.treinoAtualId ?? null} diasConectados={opcoes.diasConectados}
      onSelect={onSelect} onClose={onClose} />);
  });
  return { renderer, onSelect, onClose };
}

const textos = (no: ReactTestInstance) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as string);

async function tocar(r: ReactTestRenderer, rotulo: string) {
  const opcao = r.root.findAll((n) => (n.type as unknown) === 'Pressable').find((n) => textos(n).includes(rotulo));
  expect(opcao, `opção ${rotulo}`).toBeDefined();
  await act(async () => { opcao!.props.onPress(); });
}

describe('PlanoPickerModal — descanso prescrito pelo personal', () => {
  it('mostra "Descanso ✓" e deixa "Sem treino" sem marca', async () => {
    const { renderer } = await abrir({ diasConectados: descanso });
    expect(textos(renderer.root)).toEqual(['TER', 'Descanso', '✓', 'Sem treino', 'Treino A', '', 'Treino B', '']);
  });

  it('o treino local guardado por baixo do descanso não aparece marcado', async () => {
    const { renderer, onSelect } = await abrir({ diasConectados: descanso, treinoAtualId: 't1' });
    expect(textos(renderer.root).filter((x) => x === '✓')).toHaveLength(1);
    await tocar(renderer, 'Treino A');
    expect(onSelect).toHaveBeenCalledWith('t1');
  });

  it.each([['Sem treino', null], ['Treino B', 't2']] as const)('trocar o descanso por "%s" grava %s', async (rotulo, valor) => {
    const { renderer, onSelect } = await abrir({ diasConectados: descanso });
    await tocar(renderer, rotulo);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(valor);
  });

  it.each([['Sem treino', null], ['Treino B', 't2']] as const)('trocar a ficha do personal por "%s" grava %s', async (rotulo, valor) => {
    const { renderer, onSelect } = await abrir({ diasConectados: comFicha });
    expect(textos(renderer.root).slice(0, 4)).toEqual(['TER', 'Ficha do personal', '✓', 'Sem treino']);
    await tocar(renderer, rotulo);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(valor);
  });
});

describe('PlanoPickerModal — tocar na opção já marcada', () => {
  it('dia vazio mostra "Sem treino ✓"; tocar nela só fecha', async () => {
    const { renderer, onSelect, onClose } = await abrir();
    expect(textos(renderer.root).slice(0, 3)).toEqual(['TER', 'Sem treino', '✓']);
    await tocar(renderer, 'Sem treino');
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('treino próprio já selecionado só fecha', async () => {
    const { renderer, onSelect, onClose } = await abrir({ treinoAtualId: 't1' });
    await tocar(renderer, 'Treino A');
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([['Descanso', descanso], ['Ficha do personal', comFicha]] as const)(
    'a linha "%s" do dia conectado não é tocável, então nada é gravado', async (rotulo, diasConectados) => {
      const { renderer } = await abrir({ diasConectados });
      expect(textos(renderer.root)).toContain(rotulo);
      const tocaveis = renderer.root.findAll((n) => (n.type as unknown) === 'Pressable').filter((n) => textos(n).includes(rotulo));
      expect(tocaveis).toEqual([]);
    });
});
