import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { UltimaExecucaoValida } from '../../../domain/historico/repositories/HistoricoRepository';
import { ordenarPorTexto } from '../../../domain/shared/ordenarPorTexto';
import { type AppLocale,translate } from '../../shared/i18n/core';
import { formatNumber } from '../../shared/i18n/formatters';
import { metadataLabel } from '../exerciseMetadataLabels';
import { muscleGroupsLabel } from '../muscleGroupLabel';

export interface ExerciseCardViewModel {
  id: string;
  title: string;
  subtitle: string;
  meta: string;
  ultimoPeso: string | null;
  nameVariations: string[];
  equipment: string | null;
  primaryEquipment: string | null;
  secondaryEquipment: string | null;
}

export interface ExerciseSectionViewModel {
  groupMuscle: string;
  cards: ExerciseCardViewModel[];
}

export interface ExerciseCatalogViewModel {
  sections: ExerciseSectionViewModel[];
  /** Flat list kept for backwards compat with tests that check card structure */
  cards: ExerciseCardViewModel[];
  emptyStateMessage: string | null;
}

// Canonical order for main muscle groups; unknown muscle groups go just after,
// and non-strength category sections (Cardio etc.) are ordered after all of them.
const GROUP_ORDER: string[] = [
  'Peito', 'Costas', 'Ombros', 'Biceps', 'Triceps',
  'Quadriceps', 'Posterior', 'Gluteos', 'Panturrilha',
  'Abdomen', 'Trapezio', 'Antebraco',
];

// Category sections (used by non-strength exercises) always render after the
// muscle-group sections, in this canonical order.
const CATEGORY_ORDER: string[] = [
  'Cardio', 'Mobilidade', 'Alongamento', 'Aquecimento', 'Reabilitacao',
];

function groupOrder(group: string): number {
  const muscleIdx = GROUP_ORDER.indexOf(group);
  if (muscleIdx !== -1) return muscleIdx;
  const categoryIdx = CATEGORY_ORDER.indexOf(group);
  if (categoryIdx !== -1) return GROUP_ORDER.length + 1 + categoryIdx;
  // Unknown muscle group: after the known muscles, before category sections.
  return GROUP_ORDER.length;
}

export type CatalogSortMode = 'nome' | 'ultimo_uso';

export function buildExerciseCatalogViewModel(
  exercises: ExercisePrimitives[],
  ultimosPesos: Map<string, UltimaExecucaoValida> = new Map(),
  sortMode: CatalogSortMode = 'nome',
  locale: AppLocale = 'pt-BR'
): ExerciseCatalogViewModel {
  if (exercises.length === 0) {
    return {
      sections: [],
      cards: [],
      emptyStateMessage: translate(locale, 'exercises.catalog.emptyStateMessage'),
    };
  }

  const byGroup = new Map<string, ExerciseCardViewModel[]>();

  for (const exercise of exercises) {
    const groups = exercise.groupMuscles;
    const groupLabel = muscleGroupsLabel(exercise.groupMuscles, locale);
    const ultima = ultimosPesos.get(exercise.id);
    const card: ExerciseCardViewModel = {
      id: exercise.id,
      title: exercise.name,
      subtitle: exercise.category ? `${groupLabel} · ${metadataLabel('category', exercise.category, locale)}` : groupLabel,
      meta: exercise.equipment
        ? translate(locale, 'exercises.catalog.equipamentoLabel', { equipamento: metadataLabel('equipment', exercise.equipment, locale) })
        : translate(locale, 'exercises.catalog.equipamentoLivre'),
      ultimoPeso: ultima
        ? translate(locale, 'exercises.catalog.ultimoLabel', { carga: formatNumber(ultima.cargaKg, locale), reps: ultima.repeticoes })
        : null,
      nameVariations: exercise.nameVariations,
      equipment: exercise.equipment,
      primaryEquipment: exercise.primaryEquipment,
      secondaryEquipment: exercise.secondaryEquipment,
    };
    for (const group of groups) {
      const list = byGroup.get(group) ?? [];
      list.push(card);
      byGroup.set(group, list);
    }
  }

  const sections: ExerciseSectionViewModel[] = Array.from(byGroup.entries())
    .sort(([a], [b]) => {
      const diff = groupOrder(a) - groupOrder(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    })
    .map(([groupMuscle, cards]) => ({
      groupMuscle,
      cards: sortMode === 'ultimo_uso'
        ? // Já em ordem alfabética; a ordenação estável por data preserva essa ordem entre os sem uso.
          ordenarPorTexto(cards, (card) => card.title).sort((a, b) => {
            const da = ultimosPesos.get(a.id)?.dataExecucao ?? '';
            const db = ultimosPesos.get(b.id)?.dataExecucao ?? '';
            if (da === db) return 0;
            if (!da) return 1;
            if (!db) return -1;
            return da < db ? 1 : -1;
          })
        : ordenarPorTexto(cards, (card) => card.title),
    }));

  return {
    sections,
    cards: sections.flatMap((s) => s.cards),
    emptyStateMessage: null,
  };
}
