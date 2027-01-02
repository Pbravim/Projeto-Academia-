import { exerciseNameLabel } from './exerciseNameLabel';

type LabelLocale = 'pt-BR' | 'en-US';

// Valor guardado (sem acento, nunca muda) → rótulo exibido por idioma.
// Grupo criado pelo usuário não está na tabela e aparece como foi digitado.
const LABELS: Record<string, Record<LabelLocale, string>> = {
  Peito:        { 'pt-BR': 'Peito',        'en-US': 'Chest' },
  Costas:       { 'pt-BR': 'Costas',       'en-US': 'Back' },
  Ombros:       { 'pt-BR': 'Ombros',       'en-US': 'Shoulders' },
  Biceps:       { 'pt-BR': 'Bíceps',       'en-US': 'Biceps' },
  Triceps:      { 'pt-BR': 'Tríceps',      'en-US': 'Triceps' },
  Quadriceps:   { 'pt-BR': 'Quadríceps',   'en-US': 'Quadriceps' },
  Posterior:    { 'pt-BR': 'Posterior',    'en-US': 'Hamstrings' },
  Gluteos:      { 'pt-BR': 'Glúteos',      'en-US': 'Glutes' },
  Panturrilha:  { 'pt-BR': 'Panturrilha',  'en-US': 'Calves' },
  Abdomen:      { 'pt-BR': 'Abdômen',      'en-US': 'Abs' },
  Trapezio:     { 'pt-BR': 'Trapézio',     'en-US': 'Traps' },
  Antebraco:    { 'pt-BR': 'Antebraço',    'en-US': 'Forearms' },
  Cardio:       { 'pt-BR': 'Cardio',       'en-US': 'Cardio' },
  Mobilidade:   { 'pt-BR': 'Mobilidade',   'en-US': 'Mobility' },
  Alongamento:  { 'pt-BR': 'Alongamento',  'en-US': 'Stretching' },
  Aquecimento:  { 'pt-BR': 'Aquecimento',  'en-US': 'Warm-up' },
  Reabilitacao: { 'pt-BR': 'Reabilitação', 'en-US': 'Rehabilitation' },
  Outros:       { 'pt-BR': 'Outros',       'en-US': 'Other' },
};

/** Aceita um grupo só ou vários já juntos por vírgula, como nos snapshots da sessão ("Quadriceps, Gluteos"). */
export function muscleGroupLabel(value: string, locale: LabelLocale = 'pt-BR'): string {
  if (!value.includes(',')) return LABELS[value.trim()]?.[locale] ?? value;
  return value.split(',').map((parte) => LABELS[parte.trim()]?.[locale] ?? parte.trim()).join(', ');
}

export function muscleGroupsLabel(values: readonly string[], locale: LabelLocale = 'pt-BR'): string {
  return values.map((value) => muscleGroupLabel(value, locale)).join(', ');
}

// Músculos do catálogo cujo valor guardado não é português: acentuar não basta.
const MUSCULOS_EM_PORTUGUES: Record<string, string> = { serratus_anterior: 'serrátil anterior' };

/** Músculo guardado como "flexores_antebraco", na forma de exibição. */
export function musculoLabel(value: string, locale: LabelLocale = 'pt-BR'): string {
  return (locale === 'pt-BR' ? MUSCULOS_EM_PORTUGUES[value] : undefined) ?? exerciseNameLabel(value.replaceAll('_', ' '));
}
