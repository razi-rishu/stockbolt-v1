/**
 * Industries and How it works. Industry names and activity
 * counts are read from the app's own taxonomy (industry-taxonomy.ts).
 */
import { useTranslation } from 'react-i18next';
import { UserPlus, Settings2, Rocket } from 'lucide-react';
import { INDUSTRY_FAMILIES, activitiesOf } from '@/core/global-config/industry-taxonomy';
import { Reveal, SectionHead } from './landing-parts';
import { FEATURED_FAMILIES } from './landing-content';

export function LandingIndustries() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language?.startsWith('ar');
  const featuredKeys = new Set(FEATURED_FAMILIES.map((f) => f.key));
  const others = INDUSTRY_FAMILIES.filter((f) => !featuredKeys.has(f.key));
  const name = (key: string) => {
    const fam = INDUSTRY_FAMILIES.find((f) => f.key === key);
    return fam ? (ar ? fam.name_ar : fam.name) : key;
  };

  return (
    <section id="industries" className="lp-section lp-section-subtle" aria-labelledby="lp-industries-title">
      <div className="lp-wrap">
        <SectionHead id="lp-industries-title" kicker={t('landing.industries.kicker')} title={t('landing.industries.title')} lead={t('landing.industries.lead')} />
        <ul className="lp-ind-grid">
          {FEATURED_FAMILIES.map((f, i) => (
            <li key={f.key}>
              <Reveal delay={(i % 3) * 0.05} style={{ height: '100%' }}>
                <div className="lp-ind-card">
                  <div className="lp-ind-top">
                    <span className="lp-icon lp-icon-plain" aria-hidden="true"><f.icon size={20} /></span>
                    <span className="lp-ind-count">{t('landing.industries.activities', { count: activitiesOf(f.key).length })}</span>
                  </div>
                  <h3>{name(f.key)}</h3>
                  <p>{t(`landing.industries.lines.${f.key}`)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
        <div className="lp-ind-more">
          <p>{t('landing.industries.more', { count: others.length })}</p>
          <div>{others.map((f) => <span key={f.key} className="lp-chip">{ar ? f.name_ar : f.name}</span>)}</div>
        </div>
      </div>
    </section>
  );
}

export function LandingHow() {
  const { t } = useTranslation();
  const steps = [
    { n: 1, icon: UserPlus }, { n: 2, icon: Settings2 }, { n: 3, icon: Rocket },
  ];
  return (
    <section id="how-it-works" className="lp-section" aria-labelledby="lp-how-title">
      <div className="lp-wrap">
        <SectionHead center id="lp-how-title" kicker={t('landing.how.kicker')} title={t('landing.how.title')} />
        <ol className="lp-grid lp-grid-3 lp-steps" style={{ listStyle: 'none', padding: 0 }}>
          {steps.map((s, i) => (
            <li key={s.n}>
              <Reveal delay={i * 0.08} style={{ height: '100%' }}>
                <div className="lp-card lp-step">
                  <span className="lp-step-num" aria-hidden="true"><s.icon size={20} /></span>
                  <span className="lp-step-label">{t('landing.how.step', { n: s.n })}</span>
                  <h3>{t(`landing.how.s${s.n}_title`)}</h3>
                  <p>{t(`landing.how.s${s.n}_text`)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
