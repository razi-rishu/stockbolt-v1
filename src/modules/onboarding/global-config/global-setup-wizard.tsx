/**
 * Global v1 — the seven-step Smart Hybrid wizard for an EXISTING company.
 * App.tsx registers it at /dev/global-setup in development and at
 * Settings → Business Configuration while VITE_GLOBAL_ONBOARDING is on.
 *
 * Opens with the company's saved configuration, or, for a legacy company, with
 * exactly what it has today (legacyConfiguration).
 *  - Step 2 picks activities, step 5 adjusts modules, step 7 saves through
 *    save_company_configuration (global01: own company, settings.write).
 *  - Step 3 (Phase 3) reviews currency, financial year, chart template and
 *    costing; the financial year can change only before the first transaction
 *    (global02 enforces it in the database).
 *  - Step 6 (Phase 6) manages branches, warehouse branches and user branch
 *    assignments (global03; assignments don't restrict access in v1).
 *  - Phase 7: choices autosave to the user's draft and resume after a reload.
 *    A new company whose activation stopped after the company was created
 *    (its onboarding draft points at this company and no configuration was
 *    saved) is offered here to finish, starting from what it had chosen.
 */
import { OceanPage } from '@/components/ocean-list';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card } from '@/ui/card';
import { getAdapter } from '@/data/index';
import { useCompany, useProjectsEnabled } from '@/hooks/use-company-currency';
import { useAuthStore } from '@/store/auth';
import { hasPerm } from '@/lib/permissions';
import {
  WIZARD_STEPS, buildConfiguration, choicesFrom, droppedModules, effectiveConfiguration, getCountryPack,
  isModuleKey, toStoredConfiguration, type ModuleKey, type WizardChoices,
} from '@/core/global-config';
import { ActivityPicker } from './activity-picker';
import { ModulePanel } from './module-panel';
import { IdentityStep, ReviewStep, TaxStep } from './wizard-steps';
import { AccountingStep } from './accounting-step';
import { BranchesManager } from './branches-step';
import { useSetupDraft } from './use-setup-draft';
import { LegalStructureForm } from './legal-structure-form';
import { CurrencyDisplaySettings } from './currency-display-settings';
import type { LegalForm, LegalStructure } from '@/core/global-config';

const STEP_LABEL: Record<(typeof WIZARD_STEPS)[number]['key'], string> = {
  organization_identity: 'global_config.wizard.s1', business_activities: 'global_config.wizard.s2',
  accounting_setup: 'global_config.wizard.s3', taxation_compliance: 'global_config.wizard.s4',
  module_configuration: 'global_config.wizard.s5', branches_team: 'global_config.wizard.s6',
  review_activation: 'global_config.wizard.s7',
};

/** Choices from a stored draft, keeping only well-formed keys (the engine re-validates the rest). */
/** The company's legal-structure columns (global05; not yet in generated types). */
function legalFromCompany(c: object): LegalStructure {
  const r = c as Partial<Record<keyof LegalStructure, string | null>>;
  return {
    legal_form: (r.legal_form ?? null) as LegalForm | null, legal_name: r.legal_name ?? null,
    registration_number: r.registration_number ?? null, registration_authority: r.registration_authority ?? null,
    incorporation_date: r.incorporation_date ?? null,
  };
}

/** Same activities, primary activity and module choices, ignoring order. */
function sameChoices(a: WizardChoices, b: WizardChoices): boolean {
  const set = (x: string[]) => [...new Set(x)].sort().join(',');
  return set(a.activity_keys) === set(b.activity_keys) && a.primary_activity_key === b.primary_activity_key
    && set(a.enable) === set(b.enable) && set(a.disable) === set(b.disable);
}

function choicesFromDraft(raw: unknown): WizardChoices | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const acts = strs(r.activity_keys);
  if (acts.length === 0) return null;
  const primary = typeof r.primary_activity_key === 'string' ? r.primary_activity_key : typeof r.primary === 'string' ? r.primary : acts[0];
  return { activity_keys: acts, primary_activity_key: acts.includes(primary) ? primary : acts[0],
    enable: strs(r.enable).filter(isModuleKey), disable: strs(r.disable).filter(isModuleKey) };
}

export default function GlobalSetupWizardPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const company = useCompany();
  // Viewing needs settings.read (the route); saving needs settings.write,
  // which save_company_configuration also enforces on the server.
  const { role, permissions } = useAuthStore();
  const canWrite = hasPerm(role, permissions, 'settings.write');
  const canUsers = hasPerm(role, permissions, 'users.manage');
  const projectsEnabled = useProjectsEnabled();
  const country = company?.country_code ?? 'AE';
  const pack = getCountryPack(country);
  const [step, setStep] = useState(0);
  const [choices, setChoices] = useState<WizardChoices | null>(null);
  const [unfinished, setUnfinished] = useState(false);
  // No saved choices and nothing to resume: the company runs with every module
  // on (legacy). Don't pre-tick the old auto-parts default — make the owner choose.
  const [notSetUp, setNotSetUp] = useState(false);

  const { data: stored, isLoading } = useQuery({
    queryKey: ['company_configuration', company?.id],
    queryFn: () => getAdapter().companyConfiguration.get(company!.id),
    enabled: !!company?.id,
  });
  const { data: locked = false } = useQuery({
    queryKey: ['company_has_transactions', company?.id],
    queryFn: () => getAdapter().companyConfiguration.hasTransactions(company!.id),
    enabled: !!company?.id,
  });
  const { data: coa = [] } = useQuery({
    queryKey: ['coa', company?.id],
    queryFn: () => getAdapter().coa.list(company!.id),
    enabled: !!company?.id,
  });
  const current = useMemo(
    () => (company && !isLoading ? effectiveConfiguration(stored ?? null, { country_code: country, projects_enabled: projectsEnabled }) : null),
    [company, isLoading, stored, country, projectsEnabled],
  );

  // Phase 7 — drafts: this wizard's own, and a new company's unfinished activation.
  const own = useSetupDraft('configuration', canWrite);
  const onboarding = useSetupDraft('onboarding', canWrite);
  const started = useRef(false);
  useEffect(() => {
    if (!current || started.current || !own.loaded || !onboarding.loaded || !company) return;
    started.current = true;
    const leftover = onboarding.draft?.company_id === company.id && !stored
      ? choicesFromDraft((onboarding.draft.payload as { global?: unknown }).global) : null;
    const mine = own.draft?.company_id === company.id ? choicesFromDraft((own.draft.payload as { choices?: unknown }).choices) : null;
    const blank = !stored && !leftover && !mine;
    setChoices(leftover ?? mine ?? (blank
      ? { activity_keys: [], primary_activity_key: '', enable: [], disable: [] }
      : choicesFrom(current)));
    if (leftover) setUnfinished(true);
    if (blank) {
      setNotSetUp(true);
      setStep(WIZARD_STEPS.findIndex((s) => s.key === 'business_activities'));
    }
    if (!leftover && mine) {
      const at = WIZARD_STEPS.findIndex((s) => s.key === own.draft!.step);
      if (at >= 0) setStep(at);
    }
  }, [current, own.loaded, onboarding.loaded, own.draft, onboarding.draft, company, stored]);

  // Only unsaved work is worth resuming. Moving between tabs with nothing
  // changed used to leave a draft behind, so the next visit reopened on a
  // random tab; now a draft exists only while the choices differ from the
  // saved configuration, and going back to them clears it.
  const hadDraft = useRef(false);
  useEffect(() => {
    if (!choices || !company || !canWrite || !started.current || !current) return;
    if (choices.activity_keys.length === 0) return;   // nothing chosen yet: nothing to resume
    if (sameChoices(choices, choicesFrom(current))) {
      if (hadDraft.current || own.draft?.company_id === company.id) { hadDraft.current = false; void own.remove(); }
      return;
    }
    hadDraft.current = true;
    own.save(WIZARD_STEPS[step].key, { choices }, company.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- save on every change of what the user chose
  }, [choices, step]);

  const config = useMemo(() => (choices
    ? buildConfiguration({ country_code: country, activities: { activity_keys: choices.activity_keys, primary_activity_key: choices.primary_activity_key || undefined }, modules: { enable: choices.enable, disable: choices.disable } })
    : null), [choices, country]);

  const save = useMutation({
    mutationFn: () => getAdapter().companyConfiguration.save(toStoredConfiguration(config!)),
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['company_configuration', company?.id] });
      await own.remove();
      if (unfinished) { await onboarding.remove(); setUnfinished(false); }
      setNotSetUp(false);
      qc.invalidateQueries({ queryKey: ['company_configuration'] });
    },
  });

  // Phase 3 — the financial year, only before the first transaction.
  const fyFromCompany = (company?.fiscal_year_start ?? '2000-01-01').slice(5, 7);
  const [fyMonth, setFyMonth] = useState<string | null>(null);
  const saveFy = useMutation({
    mutationFn: () => getAdapter().companies.update(company!.id, {
      fiscal_year_start: `${(company!.fiscal_year_start ?? `${new Date().getFullYear()}-01-01`).slice(0, 4)}-${fyMonth}-01`,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['company', company?.id] });
      qc.invalidateQueries({ queryKey: ['company_has_transactions', company?.id] });
    },
  });

  if (!company || !choices || !config || !current) return <p className="p-4 text-sm text-ink-secondary">{t('common.loading')}</p>;

  const toggleActivity = (k: string) => setChoices((c) => {
    const acts = c!.activity_keys.includes(k) ? c!.activity_keys.filter((x) => x !== k) : [...c!.activity_keys, k];
    return { ...c!, activity_keys: acts, primary_activity_key: acts.includes(c!.primary_activity_key) ? c!.primary_activity_key : acts[0] ?? '' };
  });
  const toggleModule = (k: ModuleKey, on: boolean) => setChoices((c) => ({
    ...c!, enable: on ? [...c!.enable.filter((x) => x !== k), k] : c!.enable.filter((x) => x !== k),
    disable: on ? c!.disable.filter((x) => x !== k) : [...c!.disable.filter((x) => x !== k), k],
  }));
  const key = WIZARD_STEPS[step].key;
  const fyEditable = canWrite && !locked;

  return (
    // Ocean Teal (UI v1.1): frame only — the same seven steps, choices,
    // saves and activation; step contents follow the scoped teal palette.
    <OceanPage
      testid="business-config-ocean"
      title={t('global_config.wizard.title')}
      subtitle={t('settingsNav.items.business_configuration.desc')}
      below={
        <ol className="sb-chips sb-wiz-steps" aria-label={t('global_config.wizard.title')}>
          {WIZARD_STEPS.map((s, i) => (
            <li key={s.key}>
              <button type="button" onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}
                className={`sb-chip ${i === step ? 'active' : ''}`}>
                <bdi dir="ltr" className="sb-chip-count">{s.step}</bdi>{t(STEP_LABEL[s.key])}
              </button>
            </li>
          ))}
        </ol>
      }
    >
      {unfinished && <p className="sb-alert sb-alert-warn" data-testid="unfinished-activation">{t('global_config.draft.unfinished')}</p>}
      {notSetUp && !save.isSuccess && <p className="sb-alert sb-alert-warn" data-testid="business-not-set-up">{t('setupPrompt.page_note')}</p>}
      <Card padding="md" data-testid={`step-${key}`} className="sb-card sb-wiz-card">
        {key === 'organization_identity' && (
          <>
            <IdentityStep company_name={company.name} pack={pack} />
            {/* Phase 2 (global05): legal structure, saved on its own. */}
            <LegalStructureForm key={company.id}
              company_id={company.id} country_code={country} canWrite={canWrite}
              initial={legalFromCompany(company)} />
          </>
        )}
        {key === 'business_activities' && <ActivityPicker selected={choices.activity_keys} primary={choices.primary_activity_key}
          onToggle={toggleActivity} onPrimary={(k) => setChoices((c) => ({ ...c!, primary_activity_key: k }))} />}
        {key === 'accounting_setup' && (
          <AccountingStep country_code={country} currency={company.base_currency ?? company.currency ?? pack.currency}
            fy_month={fyMonth ?? fyFromCompany} existing_accounts={coa.length} locked={locked}
            onFyMonth={fyEditable ? setFyMonth : undefined}
            onSaveFy={fyEditable && fyMonth && fyMonth !== fyFromCompany ? () => saveFy.mutate() : undefined}
            saving={saveFy.isPending} saved={saveFy.isSuccess}
            error={saveFy.error instanceof Error ? saveFy.error.message : ''} />
        )}
        {/* phase143 — Currency & display (code / symbol), saved on its own. */}
        {key === 'accounting_setup' && <CurrencyDisplaySettings key={company.id} company={company} canWrite={canWrite} />}
        {key === 'taxation_compliance' && <TaxStep pack={pack} />}
        {key === 'module_configuration' && <ModulePanel country_code={country} recommendations={config.recommendations} enabled={config.modules} rejected={config.issues} onToggle={toggleModule} />}
        {key === 'branches_team' && (
          <BranchesManager company_id={company.id} canSettings={canWrite} canUsers={canUsers}
            showWarehouses={config.modules.includes('inventory')} />
        )}
        {key === 'review_activation' && <ReviewStep config={config} dropped={droppedModules(current, config)} saving={save.isPending}
          saved={save.isSuccess} error={save.error instanceof Error ? save.error.message : ''} canWrite={canWrite} onSave={() => save.mutate()} />}
      </Card>
      <div className="sb-form-actions" style={{ justifyContent: 'space-between' }}>
        <button type="button" disabled={step === 0} onClick={() => setStep((s) => s - 1)} className="sb-secondary-btn">{t('global_config.wizard.back')}</button>
        <button type="button" disabled={step === WIZARD_STEPS.length - 1} onClick={() => setStep((s) => s + 1)} className="sb-primary-btn">{t('global_config.wizard.next')}</button>
      </div>
    </OceanPage>
  );
}
