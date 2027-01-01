import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import { AddExercicioSection } from '../sessao/components/AddExercicioSection';
import { EscolherExercicioModal } from '../treinos/components/EscolherExercicioModal';
import { ExercisePickerGroup } from '../treinos/components/ExercisePickerGroup';
import { SubstitutosPickerModal } from '../treinos/components/SubstitutosPickerModal';

/** #172: abrir um grupo com dezenas de exercícios montava todos de uma vez e a tela parava de responder. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('./components/ExerciseFormFields', () => ({ ChipPicker: () => null, Field: () => null, MultiChipPicker: () => null }));
vi.mock('../shared/components/JanelaDoApp', () => ({ JanelaDoApp: (p: { children?: ReactNode }) => createElement('Janela', null, p.children) }));
vi.mock('../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../shared/i18n', () => ({
  useLocale: () => 'pt-BR', useT: () => (chave: string, v?: { count?: number }) => (v?.count == null ? chave : `${chave}:${v.count}`),
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const MAIS = 'common.mostrarMais';
const catalogo = Array.from({ length: 45 }, (_, i) => ({
  id: `e${i + 1}`, name: `Supino ${String(i + 1).padStart(2, '0')}`, groupMuscles: ['Peito'], category: null, equipment: null, nameVariations: null,
  primaryEquipment: null, secondaryEquipment: null, mediaLocal: null, mediaOnline: null,
})) as unknown as ExercisePrimitives[];

let r: ReactTestRenderer;
const montar = async (elemento: ReactElement) => { await act(async () => { r = TestRenderer.create(elemento); }); };
const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
const nomes = () => textos().filter((t) => t.startsWith('Supino'));
const tocar = async (texto: string) => {
  const alvo = r.root.findAll((n) => (n.type as unknown) === 'Pressable')
    .find((p) => p.findAll((x) => (x.type as unknown) === 'Text' && [x.props.children].flat().join('').startsWith(texto)).length > 0)!;
  await act(async () => { alvo.props.onPress(); });
};
const buscar = async (texto: string) => {
  await act(async () => { r.root.find((n) => (n.type as unknown) === 'TextInput').props.onChangeText(texto); });
};

const onEscolher = vi.fn(async () => {});
const grupo = (selected: Set<string>) => (
  <ExercisePickerGroup
    group="Peito" items={catalogo} selected={selected} forceExpanded={false} hasSelection={selected.size > 0}
    onToggleSelect={onEscolher} onAdd={onEscolher} onViewMedia={vi.fn()}
  />
);

describe.each<[string, () => ReactElement]>([
  ['adicionar na sessão', () => <AddExercicioSection availableExercises={catalogo} onAdd={onEscolher} />],
  ['adicionar no treino', () => grupo(new Set())],
  ['escolher substitutos', () => (
    <SubstitutosPickerModal visible excludeExercicioId="x" currentAlternativaIds={new Set()} allExercises={catalogo} onAdd={onEscolher} onClose={vi.fn()} />
  )],
])('grupo grande — %s', (_nome, elemento) => {
  it('abre com 20, mostra o resto aos poucos, na mesma ordem, e o último continua tocável', async () => {
    onEscolher.mockClear();
    await montar(elemento());
    await tocar('Peito');
    expect(nomes()).toEqual(catalogo.slice(0, 20).map((e) => e.name));
    expect(textos()).toContain(`${MAIS}:25`);

    await tocar(MAIS);
    expect(nomes()).toHaveLength(40);
    await tocar(MAIS);
    expect(nomes()).toEqual(catalogo.map((e) => e.name));
    expect(textos().some((t) => t.startsWith(MAIS))).toBe(false);

    await tocar('Supino 45');
    expect(onEscolher).toHaveBeenCalledWith('e45');
  });

  it('fechar e abrir de novo volta aos 20 primeiros', async () => {
    await montar(elemento());
    await tocar('Peito');
    await tocar(MAIS);
    await tocar('Peito');
    await tocar('Peito');
    expect(nomes()).toHaveLength(20);
  });
});

it('a busca olha o grupo inteiro, não só os que já apareceram', async () => {
  await montar(<AddExercicioSection availableExercises={catalogo} onAdd={onEscolher} />);
  await buscar('supino 45');
  expect(nomes()).toEqual(['Supino 45']);
});

it('o total e a seleção do grupo não dependem do que está na tela', async () => {
  await montar(grupo(new Set(['e45'])));
  await tocar('Peito');
  expect(textos()).toContain('45');
  expect(textos()).not.toContain('✓');
  await tocar(MAIS);
  await tocar(MAIS);
  expect(textos()).toContain('✓');
});

it('importar treino: cada busca nova recomeça dos 20 primeiros', async () => {
  await montar(
    <EscolherExercicioModal visible nomeSugerido="x" candidatos={[]} catalogo={catalogo} onSelect={vi.fn()} onCriarCustom={vi.fn()} onClose={vi.fn()} />,
  );
  await buscar('supi');
  expect(nomes()).toHaveLength(20);
  await tocar(MAIS);
  expect(nomes()).toHaveLength(40);
  await buscar('supino');
  expect(nomes()).toHaveLength(20);
});
