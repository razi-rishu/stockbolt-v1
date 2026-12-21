import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import { friendlyText } from '@/lib/error-message';
import { issueText } from '@/modules/onboarding/global-config/labels';

const i18n = i18next.createInstance();
beforeAll(() => i18n.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } }));

describe('setup errors name what is wrong', () => {
  it('names the module and the country', () => {
    expect(issueText(i18n.t, false, { code: 'not_available_in_country', subject: 'tax_returns', detail: 'QA' }))
      .toBe('Tax Returns: Not available in Qatar.');
    expect(issueText(i18n.t, false, { code: 'required_by', subject: 'inventory', detail: 'pos' }))
      .toBe('Inventory & Warehouses: Stays on: needed by Point of Sale.');
  });
  it('puts the reasons in the create-company message', () => {
    expect(i18n.t('global_config.onboarding.invalid', { reasons: 'REASON' })).toContain('REASON');
  });
  it("keeps the server's own reason", () => {
    expect(friendlyText((k) => i18n.t(k), new Error('complete_onboarding: country not supported')))
      .toContain('country not supported');
  });
});
