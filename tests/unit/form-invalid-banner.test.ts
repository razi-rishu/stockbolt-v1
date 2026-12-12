/**
 * The form error banner shows the sentence, not the translation key, when a
 * schema stores a key as the message (found with the MSME Udyam check; the
 * UAE Peppol and Saudi building-number checks had the same raw-key banner).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import i18n from 'i18next';
import { firstFormError } from '../../src/hooks/use-form-invalid-banner';

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: { msme: { udyam_invalid: 'Use the format UDYAM-KL-07-0012345.' } } } } });
});

describe('firstFormError', () => {
  it('translates a key-style message', () => {
    expect(firstFormError({ udyam_number: { type: 'custom', message: 'msme.udyam_invalid' } } as never))
      .toBe('Udyam number: Use the format UDYAM-KL-07-0012345.');
  });
  it('leaves a plain message alone', () => {
    expect(firstFormError({ name: { type: 'too_small', message: 'Required' } } as never)).toBe('Name: Required');
  });
});
