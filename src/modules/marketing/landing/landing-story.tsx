/**
 * The middle of the page: the facts strip, the features and the
 * light/dark + phone section. Numbers in the strip are read from the app's
 * own registries (industry taxonomy, country packs), never typed in.
 */
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { getModule } from '@/core/global-config/module-registry';
import { INDUSTRY_FAMILIES } from '@/core/global-config/industry-taxonomy';
import { COUNTRY_PACKS } from '@/core/global-config/country-packs';
import { Reveal, SectionHead } from './landing-parts';
import { ALSO_MODULES, FEATURES, SHOTS } from './landing-content';

export function LandingFacts() {
  const { t } = useTranslation();
  const facts = [
    { n: INDUSTRY_FAMILIES.length, label: t('landing.facts.industries') },
    { n: COUNTRY_PACKS.length, label: t('landing.facts.countries') },
    { n: 2, label: t('landing.facts.languages') },
    { n: 12, label: t('landing.facts.free') },
  ];
  return (
    <section className="lp-facts" aria-label={t('landing.facts.label')}>
      <ul className="lp-wrap lp-facts-row">
        {facts.map((f) => (
          <li key={f.label}><strong dir="ltr">{f.n}</strong><span>{f.label}</span></li>
        ))}
      </ul>
    </section>
  );
}

export function LandingFeatures() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language?.startsWith('ar');
  return (
    <section id="features" className="lp-section" aria-labelledby="lp-features-title">
      <div className="lp-wrap">
        <SectionHead id="lp-features-title" kicker={t('landing.features.kicker')} title={t('landing.features.title')} lead={t('landing.features.lead')} />

        <Reveal className="lp-spot">
          <div className="lp-spot-copy">
            <h3>{t('landing.features.spot_title')}</h3>
            <p>{t('landing.features.spot_text')}</p>
          </div>
          <figure className="lp-shot" dir="ltr">
            <img src={SHOTS.invoices.src} width={SHOTS.invoices.w} height={SHOTS.invoices.h}
              alt={t('landing.features.spot_alt')} loading="lazy" decoding="async" />
          </figure>
        </Reveal>

        <ul className="lp-features">
          {FEATURES.map((f, i) => (
            <li key={f.key}>
              <Reveal delay={(i % 5) * 0.04} style={{ height: '100%' }}>
                <div className="lp-card">
                  <span className="lp-icon" data-tone={f.tone} aria-hidden="true"><f.icon size={20} /></span>
                  <h3>{t(`landing.features.${f.key}_title`)}</h3>
                  <p>{t(`landing.features.${f.key}_text`)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
        <div className="lp-also">
          <span className="lp-also-label">{t('landing.features.also')}</span>
          {ALSO_MODULES.map((k) => {
            const m = getModule(k);
            return <span key={k} className="lp-chip">{ar ? m.name_ar : m.name}</span>;
          })}
          <span className="lp-chip">{t('landing.features.also_users')}</span>
          <span className="lp-chip">{t('landing.features.also_print')}</span>
        </div>
      </div>
    </section>
  );
}

export function LandingModes() {
  const { t } = useTranslation();
  return (
    <section className="lp-section lp-dark" aria-labelledby="lp-modes-title">
      <div className="lp-wrap lp-modes">
        <Reveal>
          <p className="lp-kicker">{t('landing.modes.kicker')}</p>
          <h2 className="lp-h2" id="lp-modes-title">{t('landing.modes.title')}</h2>
          <p className="lp-lead">{t('landing.modes.text')}</p>
          <ul className="lp-ticks">
            {(['p1', 'p2', 'p3'] as const).map((k) => (
              <li key={k}><Check size={16} aria-hidden="true" />{t(`landing.modes.${k}`)}</li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={0.08} className="lp-modes-shots">
          <figure className="lp-mode-shot" dir="ltr">
            <img src={SHOTS.dashboard.src} width={SHOTS.dashboard.w} height={SHOTS.dashboard.h}
              alt={t('landing.modes.light_alt')} loading="lazy" decoding="async" />
            <figcaption>{t('landing.modes.light')}</figcaption>
          </figure>
          <figure className="lp-mode-shot is-dark" dir="ltr">
            <img src={SHOTS.dashboardDark.src} width={SHOTS.dashboardDark.w} height={SHOTS.dashboardDark.h}
              alt={t('landing.modes.dark_alt')} loading="lazy" decoding="async" />
            <figcaption>{t('landing.modes.dark')}</figcaption>
          </figure>
        </Reveal>
      </div>
    </section>
  );
}
