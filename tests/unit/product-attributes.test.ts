import { describe, it, expect } from 'vitest';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { BUSINESS_ACTIVITIES } from '@/core/global-config';
import {
  ATTRIBUTE_FIELDS, FAMILY_FIELDS, industryAttributeFields, attributesForSave, attributesToForm,
} from '@/lib/product-attributes';

const activityOf = (family: string) => BUSINESS_ACTIVITIES.find((a) => a.family === family)!.key;

describe('phase203 industry product fields', () => {
  it('offers nothing without a business setup, and nothing extra to automotive', () => {
    expect(industryAttributeFields(null)).toEqual([]);
    expect(industryAttributeFields([])).toEqual([]);
    expect(industryAttributeFields([activityOf('automotive')])).toEqual([]);
  });

  it('gives construction its grade, size, material and colour', () => {
    expect(industryAttributeFields([activityOf('construction')]).map((f) => f.key))
      .toEqual(['grade', 'size', 'material', 'colour']);
  });

  it('merges several industries without repeats', () => {
    const keys = industryAttributeFields([activityOf('construction'), activityOf('trading_commerce')]).map((f) => f.key);
    expect(keys).toEqual(['grade', 'size', 'material', 'colour', 'model_number']);
  });

  it('every preset field exists and has English and Arabic labels', () => {
    const e = (en as unknown as Record<string, Record<string, string>>).productAttr;
    const a = (ar as unknown as Record<string, Record<string, string>>).productAttr;
    for (const keys of Object.values(FAMILY_FIELDS)) for (const k of keys!) {
      const f = ATTRIBUTE_FIELDS[k];
      expect(f).toBeTruthy();
      expect(e[k] && a[k]).toBeTruthy();
      if (f.kind === 'select') for (const o of f.options!) expect(e[`opt_${o}`] && a[`opt_${o}`]).toBeTruthy();
      else expect(e[`${k}_ph`] && a[`${k}_ph`]).toBeTruthy();
    }
  });

  it('saves trimmed values, numbers as numbers, drops blanks and keeps hidden values', () => {
    const saved = attributesForSave(
      { grade: ' B500 ', warranty_months: '12', size: '' },
      { size: '10 mm', variety: 'Medjool' },
    );
    expect(saved).toEqual({ grade: 'B500', warranty_months: 12, variety: 'Medjool' });
    expect(attributesToForm(saved)).toEqual({ grade: 'B500', warranty_months: '12', variety: 'Medjool' });
    expect(attributesToForm(['x'])).toEqual({});
  });
});
