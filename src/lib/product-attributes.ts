/**
 * phase203 — extra product details for each industry (Doc 2, products.attributes).
 *
 * A company is offered the fields of every industry family in its business
 * setup (company_configurations.activity_keys), without repeats, minus the
 * ones it turned off in Settings → Inventory. A company with no business setup
 * is offered none, so its product form does not change.
 *
 * Descriptive only: what is typed here is shown and searched, never posted,
 * costed or used for stock.
 */
import { BUSINESS_ACTIVITIES, type IndustryFamilyKey } from '@/core/global-config';

export type AttributeKind = 'text' | 'number' | 'select';

export interface AttributeField {
  key: string;
  kind: AttributeKind;
  /** select only: option values; labels are productAttr.opt_<value>. */
  options?: readonly string[];
}

/** Every field any industry uses. Label: productAttr.<key>, hint: productAttr.<key>_ph. */
export const ATTRIBUTE_FIELDS: Record<string, AttributeField> = {
  grade:           { key: 'grade',           kind: 'text' },
  size:            { key: 'size',            kind: 'text' },
  material:        { key: 'material',        kind: 'text' },
  colour:          { key: 'colour',          kind: 'text' },
  model_number:    { key: 'model_number',    kind: 'text' },
  warranty_months: { key: 'warranty_months', kind: 'number' },
  specification:   { key: 'specification',   kind: 'text' },
  dimensions:      { key: 'dimensions',      kind: 'text' },
  shelf_life_days: { key: 'shelf_life_days', kind: 'number' },
  storage:         { key: 'storage',         kind: 'select', options: ['ambient', 'chilled', 'frozen'] },
  generic_name:    { key: 'generic_name',    kind: 'text' },
  strength:        { key: 'strength',        kind: 'text' },
  dosage_form:     { key: 'dosage_form',     kind: 'select', options: ['tablet', 'capsule', 'syrup', 'injection', 'cream', 'drops', 'other'] },
  capacity:        { key: 'capacity',        kind: 'text' },
  voltage:         { key: 'voltage',         kind: 'text' },
  variety:         { key: 'variety',         kind: 'text' },
};

/** The fields each industry family is offered. Automotive has its own (OE, vehicles). */
export const FAMILY_FIELDS: Partial<Record<IndustryFamilyKey, readonly string[]>> = {
  construction:      ['grade', 'size', 'material', 'colour'],
  trading_commerce:  ['size', 'colour', 'material', 'model_number'],
  technology_it:     ['model_number', 'warranty_months'],
  manufacturing:     ['material', 'specification', 'dimensions'],
  food_hospitality:  ['shelf_life_days', 'storage'],
  healthcare:        ['generic_name', 'strength', 'dosage_form'],
  energy_utilities:  ['capacity', 'voltage'],
  agriculture:       ['variety', 'grade'],
};

/** Every field the company's industries offer, in order, without repeats — hidden ones included. */
export function industryAttributeFields(activity_keys: readonly string[] | null | undefined): AttributeField[] {
  const families = new Set<IndustryFamilyKey>();
  for (const k of activity_keys ?? []) {
    const a = BUSINESS_ACTIVITIES.find((x) => x.key === k);
    if (a) families.add(a.family);
  }
  const keys: string[] = [];
  for (const f of families) for (const k of FAMILY_FIELDS[f] ?? []) if (!keys.includes(k)) keys.push(k);
  return keys.map((k) => ATTRIBUTE_FIELDS[k]);
}

export type AttributeValues = Record<string, string>;

/** Stored object → form strings. Ignores anything that is not a short value. */
export function attributesToForm(stored: unknown): AttributeValues {
  const out: AttributeValues = {};
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
    }
  }
  return out;
}

/**
 * Form strings → the object to store. Values of fields not offered right now
 * (an industry removed, a field hidden) are kept, not wiped: hiding a field
 * never deletes data. Blanks are dropped; numbers are stored as numbers.
 */
export function attributesForSave(
  values: AttributeValues,
  previous: unknown = {},
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(attributesToForm(previous))) out[k] = v;
  for (const [k, raw] of Object.entries(values)) {
    const v = raw.trim().slice(0, 200);
    if (!v) { delete out[k]; continue; }
    const field = ATTRIBUTE_FIELDS[k];
    const n = Number(v);
    out[k] = field?.kind === 'number' && Number.isFinite(n) ? n : v;
  }
  return out;
}
