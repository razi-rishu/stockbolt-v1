/**
 * phase222 — "this part is already in your items": which number matched, the
 * existing item and its stock, and what the user can do about it.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { isNative } from '@/lib/platform';
import type { PartMatch } from '@/lib/part-rules';

/** A new tab on the web, so what was typed stays; the phone app has no tabs. */
function OpenItem({ id }: { id: string }) {
  const { t } = useTranslation();
  return (
    <Link to={`/products/${id}`} {...(isNative() ? {} : { target: '_blank', rel: 'noopener' })}
      className="sb-secondary-btn sb-btn-inline sb-part-btn" data-testid="part-open-existing">
      {t('partRules.open_existing')}
    </Link>
  );
}

function ItemFacts({ m }: { m: PartMatch }) {
  const { t, i18n } = useTranslation();
  const name = i18n.language.startsWith('ar') && m.name_ar ? m.name_ar : m.name;
  const facts: [string, string][] = [
    [t('products.brand'), m.brand_name ?? '—'],
    [t('partRules.make'), m.country_of_origin || '—'],
    [t('products.sku'), m.sku],
    [t('partRules.stock'), `${Number(m.stock).toLocaleString('en-US', { maximumFractionDigits: 3 })}${m.unit_code ? ` ${m.unit_code}` : ''}`],
  ];
  return (
    <div>
      <div className="sb-part-name">{name}{!m.is_active && <span className="sb-pill sb-pill-muted" style={{ marginTop: 0, marginInlineStart: 8 }}>{t('common.inactive')}</span>}</div>
      <dl className="sb-part-facts">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><bdi>{v}</bdi></dd></div>)}
      </dl>
    </div>
  );
}

export function PartDuplicateAlert({ hits, separate, same_details, onSeparate, onCancel }: {
  hits: PartMatch[];
  separate: boolean;
  /** Kept separate, but nothing tells the two items apart yet. */
  same_details: boolean;
  onSeparate: (v: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  if (!hits.length) return null;
  return (
    <section role="alert" className={`sb-part-alert ${separate && !same_details ? 'is-ok' : ''}`} data-testid="part-duplicate-alert">
      <h4><AlertTriangle size={17} aria-hidden="true" /> {t('partRules.dup_title')}</h4>
      {hits.map((m) => (
        <div key={m.id} className="sb-part-hit">
          <p>{t(m.matched_main ? 'partRules.matched_main' : 'partRules.matched_cross', { number: `⁨${m.matched_number ?? ''}⁩`, main: `⁨${m.oe_number || '—'}⁩` })}</p>
          <ItemFacts m={m} />
          <OpenItem id={m.id} />
        </div>
      ))}
      <label className="sb-check-row">
        <input type="checkbox" checked={separate} onChange={(e) => onSeparate(e.target.checked)} data-testid="part-keep-separate" />
        <span className="sb-check-text">{t('partRules.keep_separate')}
          <span className="sb-form-hint">{t(same_details ? 'partRules.same_details' : 'partRules.keep_separate_hint')}</span>
        </span>
      </label>
      {!separate && <div><button type="button" className="sb-secondary-btn sb-btn-inline sb-part-btn" onClick={onCancel}>{t('common.cancel')}</button></div>}
    </section>
  );
}

export function SkuTakenAlert({ hit }: { hit: PartMatch }) {
  const { t } = useTranslation();
  return (
    <section role="alert" className="sb-part-alert" data-testid="part-sku-taken">
      <h4><AlertTriangle size={17} aria-hidden="true" /> {t('partRules.sku_taken')}</h4>
      <div className="sb-part-hit"><ItemFacts m={hit} /><OpenItem id={hit.id} /></div>
    </section>
  );
}
