import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { DiasConectados } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { PlanoPickerModal } from './PlanoPickerModal';

/** #309: treino arquivado no dia, anúncio da opção selecionada e treino marcado sem exercícios. */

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
  { id: 't1', name: 'Treino A', objetivo: 'Força', arquivado: false },
  { id: 't2', name: 'Treino B', objetivo: null, arquivado: false },
  { id: 'v', name: 'Treino Velho', objetivo: 'Força', arquivado: true },
] as TreinoPrimitives[];

async function abrir(opcoes: { treinoAtualId?: string | null; diasConectados?: DiasConectados; vazios?: string[] } = {}) {
  const onSelect = vi.fn(async () => {});
  const onClose = vi.fn();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<PlanoPickerModal dia="ter" treinos={treinos} treinosVazios={new Set(opcoes.vazios ?? [])}
      treinoAtualId={opcoes.treinoAtualId ?? null} diasConectados={opcoes.diasConectados}
      onSelect={onSelect} onClose={onClose} />);
  });
  return { renderer, onSelect, onClose };
}

const textos = (no: ReactTestInstance) => no.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as string);
const porRotulo = (r: ReactTestRenderer, rotulo: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === rotulo);
const selecionados = (r: ReactTestRenderer) => r.root
  .findAll((n) => typeof n.type === 'string' && n.props.accessibilityState?.selected === true)
  .map((n) => n.props.accessibilityLabel);

describe('PlanoPickerModal — dia com treino arquivado', () => {
  it('mostra o treino marcado e diz que está arquivado', async () => {
    const { renderer } = await abrir({ treinoAtualId: 'v' });
    expect(textos(renderer.root).slice(0, 4)).toEqual(['TER', 'Treino Velho', 'Treino arquivado.', '✓']);
    expect(selecionados(renderer)).toEqual(['Treino Velho, Treino arquivado.']);
  });

  it('a linha do arquivado não é tocável, então nada é gravado', async () => {
    const { renderer } = await abrir({ treinoAtualId: 'v' });
    const tocaveis = renderer.root.findAll((n) => (n.type as unknown) === 'Pressable').filter((n) => textos(n).includes('Treino Velho'));
    expect(tocaveis).toEqual([]);
  });

  it('arquivado que o dia não usa não aparece como opção', async () => {
    const { renderer } = await abrir({ treinoAtualId: 't1' });
    expect(textos(renderer.root)).not.toContain('Treino Velho');
  });

  it('dia conectado esconde o arquivado guardado por baixo', async () => {
    const { renderer } = await abrir({ treinoAtualId: 'v', diasConectados: { ter: { dia: 'ter', prescricaoId: null, nome: null } } });
    expect(textos(renderer.root)).not.toContain('Treino Velho');
    expect(selecionados(renderer)).toEqual(['Descanso']);
  });
});

describe('PlanoPickerModal — leitor de tela', () => {
  it('cada opção é um botão com rótulo, e só a marcada é anunciada como selecionada', async () => {
    const { renderer } = await abrir({ treinoAtualId: 't1' });
    for (const rotulo of ['Sem treino', 'Treino A, Força', 'Treino B']) {
      expect(porRotulo(renderer, rotulo)[0]?.props.accessibilityRole, rotulo).toBe('button');
    }
    expect(selecionados(renderer)).toEqual(['Treino A, Força']);
  });

  it('dia vazio anuncia "Sem treino" como selecionado', async () => {
    const { renderer } = await abrir();
    expect(selecionados(renderer)).toEqual(['Sem treino']);
  });

  it('a ficha do personal é anunciada numa linha só, como selecionada', async () => {
    const { renderer } = await abrir({ diasConectados: { ter: { dia: 'ter', prescricaoId: 'f1', nome: 'Ficha do personal' } } });
    expect(porRotulo(renderer, 'Ficha do personal')[0]?.props.accessible).toBe(true);
    expect(selecionados(renderer)).toEqual(['Ficha do personal']);
  });

  it('treino sem exercícios é anunciado como indisponível, com o motivo', async () => {
    const { renderer } = await abrir({ vazios: ['t2'] });
    const opcao = porRotulo(renderer, 'Treino B, Adicione exercícios primeiro')[0];
    expect(opcao?.props.accessibilityState).toEqual({ selected: false, disabled: true });
  });

  it('toda linha tem pelo menos 48 de altura', async () => {
    const { renderer } = await abrir();
    const opcao = porRotulo(renderer, 'Sem treino')[0];
    const estilo = [opcao.props.style({ pressed: false })].flat().find((s) => s?.minHeight);
    expect(estilo?.minHeight).toBeGreaterThanOrEqual(48);
  });
});

describe('PlanoPickerModal — treino marcado que ficou sem exercícios', () => {
  it('tocar nele só fecha, e ele não é anunciado como indisponível', async () => {
    const { renderer, onSelect, onClose } = await abrir({ treinoAtualId: 't2', vazios: ['t2'] });
    const opcao = porRotulo(renderer, 'Treino B, Adicione exercícios primeiro')[0];
    expect(opcao.props.accessibilityState).toEqual({ selected: true, disabled: false });
    await act(async () => { opcao.props.onPress(); });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
