import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { EscolherExercicioModal } from '../../treinos/components/EscolherExercicioModal';
import { SubstitutosPickerModal } from '../../treinos/components/SubstitutosPickerModal';

import { AddExercicioSection } from './AddExercicioSection';

/** Nas listas de escolher exercício, quem tem a frase digitada no nome vem antes de quem só tem as palavras. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'), Platform: { OS: 'android' },
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView'), useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('../../exercises/components/ExerciseFormFields', () => ({ ChipPicker: () => null, Field: () => null, MultiChipPicker: () => null }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

const ex = (name: string, grupo: string) => ({
  id: name, name, groupMuscles: [grupo], category: null, equipment: null, nameVariations: [], primaryEquipment: null, secondaryEquipment: null,
  mediaLocal: null, mediaOnline: null,
}) as unknown as ExercisePrimitives;
// Em ordem alfabética e de grupo, o "Supino Reto" seria o último.
const catalogo = [ex('Supino Inclinado Reto', 'Peito'), ex('Supino Fechado Reto', 'Triceps'), ex('Supino Reto', 'Triceps')];

it.each([
  ['acrescentar na sessão', () => <AddExercicioSection availableExercises={catalogo} onAdd={vi.fn()} />],
  ['escolher na importação', () => (
    <EscolherExercicioModal visible candidatos={[]} catalogo={catalogo} nomeSugerido="" onSelect={vi.fn()} onCriarCustom={vi.fn()} onClose={vi.fn()} />
  )],
  ['substitutos do treino', () => (
    <SubstitutosPickerModal visible allExercises={catalogo} excludeExercicioId="" currentAlternativaIds={new Set()} onAdd={vi.fn()} onClose={vi.fn()} />
  )],
])('%s', async (_lista, desenhar) => {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(desenhar() as never); });
  await act(async () => { r.root.findAll((n) => (n.type as unknown) === 'TextInput')[0].props.onChangeText('supino reto'); });
  const fechados = r.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.findAll((f) => f.props.children === '▼').length > 0);
  await act(async () => { fechados.forEach((grupo) => grupo.props.onPress()); });
  const nomes = r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''))
    .filter((texto) => texto.startsWith('Supino'));
  expect(nomes).toHaveLength(3);
  expect(nomes[0]).toBe('Supino Reto');
});
