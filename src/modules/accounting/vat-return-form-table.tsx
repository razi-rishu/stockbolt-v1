/**
 * B4 — the VAT return laid out as the authority's own form (Saudi Arabia,
 * Bahrain, Oman), box by box. Presentational only: every figure comes from
 * getTaxReturn's `form`. Boxes StockBolt has no data for show "—" with a note
 * to fill them in on the portal.
 */
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import type { VatFormCountry, VatFormLine } from '@/lib/vat-return-form';

const SECTIONS: VatFormLine['section'][] = ['sales', 'purchases', 'summary'];

export function VatReturnFormTable({ country, lines, fmt }: {
  country: VatFormCountry; lines: VatFormLine[]; fmt: (n: number) => string;
}) {
  const { t } = useTranslation();
  const cell = (n: number | null, manual: boolean) => manual
    ? <span className="text-ink-tertiary" title={t('vatForm.manual')}>—</span>
    : n == null ? null : <bdi dir="ltr" className="sb-dash-num">{n < 0 ? `(${fmt(n)})` : fmt(n)}</bdi>;

  return (
    <div className="sb-acct-section" data-testid="vat-return-form">
      <p className="sb-acct-label">{t('vatForm.title')}</p>
      <p className="sb-form-hint" style={{ margin: 0 }}>{t('vatForm.hint', { authority: t(`vatForm.authority_${country}`) })}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th className="px-3 py-2 text-start font-medium" style={{ width: 64 }}>{t('vatForm.col_box')}</th>
              <th className="px-3 py-2 text-start font-medium">{t('vatForm.col_item')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('vatForm.col_amount')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('vatForm.col_vat')}</th>
            </tr>
          </thead>
          <tbody>
            {SECTIONS.map((sec) => {
              const rows = lines.filter((l) => l.section === sec);
              if (!rows.length) return null;
              return (
                <Fragment key={sec}>
                  <tr><td colSpan={4} className="px-3 pt-3 pb-1 text-xs font-semibold text-ink-secondary">{t(`vatForm.sec_${sec}`)}</td></tr>
                  {rows.map((l) => {
                    const manual = l.kind === 'manual';
                    return (
                      <tr key={l.box} data-testid={`vat-box-${l.box}`} style={l.kind === 'total' ? { fontWeight: 600 } : undefined}>
                        <td className="px-3 py-2"><bdi dir="ltr">{l.box}</bdi></td>
                        <td className="px-3 py-2">
                          {t(`vatForm.${l.key}`)}
                          {manual && <span className="sb-fx-name" style={{ display: 'block', fontSize: 12 }}>{t('vatForm.manual_short')}</span>}
                        </td>
                        <td className="px-3 py-2 text-end">{cell(l.amount, manual)}</td>
                        <td className="px-3 py-2 text-end">{cell(l.vat, manual)}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
