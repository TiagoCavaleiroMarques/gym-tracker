// constants.js — Fixed lists and defaults shared across screens:
// muscle groups, equipment types, and default values for new exercises/template rows.

export const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms',
  'Core', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Full body', 'Other',
];

export const EQUIPMENT = [
  { value: 'machine', label: 'Machine' },
  { value: 'cable', label: 'Cable' },
  { value: 'barbell', label: 'Barbell' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'other', label: 'Other' },
];

export function equipmentLabel(value) {
  return EQUIPMENT.find((e) => e.value === value)?.label || 'Other';
}

// Sensible starting weight jump per equipment type (kg). You can change it per exercise.
export const DEFAULT_INCREMENT_BY_EQUIPMENT = {
  machine: 5,
  cable: 2.5,
  barbell: 2.5,
  dumbbell: 2,
  bodyweight: 2.5,
  other: 2.5,
};

// Defaults for an exercise when it's added to a template.
export const TEMPLATE_ROW_DEFAULTS = { targetSets: 3, repMin: 8, repMax: 12 };

export const LIMITS = {
  sets: { min: 1, max: 10 },
  reps: { min: 1, max: 50 },
  incrementKg: { min: 0.5, max: 50, step: 0.5 },
  restSec: { min: 15, max: 600, step: 15 },
};
