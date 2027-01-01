import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import { enUS } from '../shared/i18n/translations/en-US';
import { ptBR } from '../shared/i18n/translations/pt-BR';

import { ExerciseDetailScreen } from './screens/ExerciseDetailScreen';
import { metadataLabel } from './exerciseMetadataLabels';

/** Uma grafia só para o halter, músculo traduzido e exemplo de peso no idioma (#309). */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' }));

vi.mock('react-native', () => ({
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'), View: host('View'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/voltar', () => ({ useFecharComVoltar: () => {} }));
vi.mock('../shared/components/Chevron', () => ({ Chevron: () => null }));
vi.mock('../shared/components/DangerButton', () => ({ DangerButton: () => null }));
vi.mock('../shared/components/PrimaryButton', () => ({ PrimaryButton: () => null }));
vi.mock('../shared/components/SecondaryButton', () => ({ SecondaryButton: () => null }));
vi.mock('./components/ExerciseMediaViewer', () => ({ MidiaDoExercicio: () => null }));

const exercicio = {
  id: 'e1', name: 'Desenvolvimento', groupMuscles: ['Ombros'], category: 'Composto', equipment: 'Halter', musculoAlvo: [],
  movementPattern: null, stabilizers: ['core', 'serratus_anterior'], executionType: null, nameVariations: [],
  primaryEquipment: 'Dumbbell', secondaryEquipment: null, mediaLocal: null, mediaOnline: null,
} as unknown as ExercisePrimitives;

async function textos(locale: 'pt-BR' | 'en-US') {
  idioma.atual = locale;
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(createElement(ExerciseDetailScreen, {
      exercicio, ultima: undefined, excluindo: false, erro: null,
      onVoltar: () => {}, onHistorico: () => {}, onEditar: () => {}, onExcluir: () => {},
    }));
  });
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as unknown);
}

describe('textos do catálogo', () => {
  it('escreve "Haltere" para os dois campos de equipamento', () => {
    expect(metadataLabel('equipment', 'Halter', 'pt-BR')).toBe('Haltere');
    expect(metadataLabel('primaryEquipment', 'Dumbbell', 'pt-BR')).toBe('Haltere');
    expect(metadataLabel('secondaryEquipment', 'Dumbbell', 'pt-BR')).toBe('Haltere');
    expect(metadataLabel('primaryEquipment', 'Dumbbell', 'en-US')).toBe('Dumbbell');
  });

  it('traduz o serrátil anterior na página do exercício, só em português', async () => {
    expect(await textos('pt-BR')).toContain('core, serrátil anterior');
    expect(await textos('en-US')).toContain('core, serratus anterior');
  });

  it('dá o exemplo de peso com o separador do idioma', () => {
    expect(ptBR.peso.form.pesoPlaceholder).toBe('Ex.: 80,5');
    expect(enUS.peso.form.pesoPlaceholder).toBe('E.g.: 80.5');
  });
});
