/**
 * ConfigurableDocTemplate — the ONE data-driven print renderer (Phase 15).
 *
 * Renders any sales document from a `DocumentData` payload, with every colour,
 * font, logo placement and section visible/hidden driven by a `PrintTemplate`
 * record + its `template_style` preset. No hardcoded colours.
 *
 * Self-contained on purpose: it does NOT import the existing _signature
 * primitives, so refining it can never destabilise the Tax-Invoice / Bolt
 * templates that ship today. The `classic` preset reproduces the current look.
 */
import { fmtQty, fmtQty2 } from '@/lib/packs';
import type { CSSProperties } from 'react';
import { ccy } from '@/lib/currency-display';
import type { DocumentData, LineItem } from '../_signature/types';
import { getTaxLabels, formatDate } from '@/lib/locale';
import { vatApplies } from '@/core/global-config/country-packs';
import type { PrintTemplate } from './types';
import { normalizeSettings } from './types';
import {
  STYLE_PRESETS, FONT_STACK, FONT_SIZE_PX, LOGO_SIZE_PX,
} from './presets';
import { amountInWords } from './amount-in-words';
import { FitToWidth } from '@/ui/fit-to-width';
import { ElegantDocTemplate } from './ElegantDocTemplate';
import { printLabels, printsArabic } from './print-arabic';
import { ZatcaQrSvg } from './zatca-qr-svg';
import { PaymentDetailsSection } from './payment-details';
import { PaperLink, PaperLinksContext, RelatedDocs } from './paper-link';

import { moneyEpsilon, moneyFractionDigits } from '@/lib/money';
interface Props {
  data:     DocumentData;
  template: PrintTemplate;
  /** Preview mode renders without the fixed A4 print geometry guards. */
  preview?: boolean;
  /** Document pages only: names and numbers open their records (paper-link.tsx). */
  links?: boolean;
}

const num = (n: number) =>
  (Number(n) || 0).toLocaleString('en-US', moneyFractionDigits());

export function ConfigurableDocTemplate({ links = false, ...props }: Props) {
  return (
    <PaperLinksContext.Provider value={links}>
      <DocTemplate {...props} />
    </PaperLinksContext.Provider>
  );
}

function DocTemplate({ data, template }: Props) {
  const preset   = STYLE_PRESETS[template.template_style] ?? STYLE_PRESETS.classic;
  const s        = normalizeSettings(template.settings);
  if (s.layout === 'elegant') return <ElegantDocTemplate data={data} template={template} settings={s} />;
  const fontStack = FONT_STACK[template.font_family] ?? FONT_STACK.Inter;
  const baseFont  = FONT_SIZE_PX[template.font_size] ?? FONT_SIZE_PX.medium;
  const logoPx    = LOGO_SIZE_PX[template.logo_size] ?? LOGO_SIZE_PX.medium;

  const C = {
    primary:   template.primary_color,
    secondary: template.secondary_color,
    accent:    template.accent_color,
    text:      template.text_color,
    hairline:  '#E2E8F0',
    paper:     '#FFFFFF',
  };

  // Tax terminology: India-GST preset forces GST/GSTIN; otherwise company country.
  const taxCountry = preset.forceGstLabels ? 'IN' : (data.company.country ?? undefined);
  const tax = getTaxLabels(taxCountry);
  // phase123 — a no-VAT company (Kuwait / Qatar) prints no tax column or row,
  // unless the document itself carries tax (historical records stay as they were).
  const showTax = vatApplies(data.company.country) || !!data.tax_total;
  // B3 — Saudi companies print Arabic beside the English labels.
  const L = printLabels(data.company.country);
  const cur = data.currency;
  const money = (n: number) => `${ccy(cur)} ${num(n)}`;
  // Payment receipts/vouchers carry `allocations` instead of line items.
  const isPayment = !!data.allocations;

  // Bank details: per-document data wins when present; otherwise fall back to
  // the template's own settings (entered in Print Settings), so banking can be
  // added without any schema change.
  const banking = data.banking ?? (
    (s.bankAccountName || s.bankName || s.bankAccountNumber || s.bankIban) ? {
      account_name:   s.bankAccountName || data.company.name,
      bank_name:      s.bankName || null,
      account_number: s.bankAccountNumber || null,
      iban:           s.bankIban || null,
    } : null);

  const labelStyle: CSSProperties = {
    fontSize:       baseFont * 0.72,
    fontWeight:     600,
    color:          C.secondary,
    textTransform:  preset.uppercaseLabels ? 'uppercase' : 'none',
    letterSpacing:  preset.uppercaseLabels ? '0.1em' : 'normal',
  };

  // The company's own designed page, drawn behind the document (see Page).
  const letterhead = s.letterheadUrl || null;

  // ── Logo + company identity block ─────────────────────────────────────────
  const logo = s.showLogo && data.company.logo_url
    ? <img src={data.company.logo_url} alt="logo" style={{ height: logoPx, width: 'auto', objectFit: 'contain' }} />
    : null;

  const companyIdentity = (onBand: boolean) => {
    const fg = onBand ? '#FFFFFF' : C.primary;
    const fgMuted = onBand ? 'rgba(255,255,255,.85)' : C.secondary;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: baseFont * 1.25, fontWeight: 700, color: fg }}>{data.company.name}</div>
        {data.company.name_ar && <div style={{ fontSize: baseFont, color: fgMuted }} dir="rtl">{data.company.name_ar}</div>}
        {(data.company.address || data.company.city) && (
          <div style={{ fontSize: baseFont * 0.82, color: fgMuted, maxWidth: '72mm' }}>
            {[data.company.address, data.company.city, data.company.country].filter(Boolean).join(', ')}
          </div>
        )}
        <div style={{ fontSize: baseFont * 0.8, color: fgMuted, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {data.company.phone && <span>{data.company.phone}</span>}
          {data.company.email && <span>· {data.company.email}</span>}
        </div>
        {data.company.trn && (
          <div style={{ fontSize: baseFont * 0.8, color: fg, fontWeight: 600 }}>
            {L(tax.registrationName)}: <span style={{ fontVariantNumeric: 'tabular-nums' }}>{data.company.trn}</span>
          </div>
        )}
      </div>
    );
  };

  // ── Document meta (title / number / dates) ────────────────────────────────
  const docMeta = (onBand: boolean) => {
    const fg = onBand ? '#FFFFFF' : C.primary;
    const fgMuted = onBand ? 'rgba(255,255,255,.85)' : C.secondary;
    return (
      <div style={{ textAlign: 'end', display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{ fontSize: baseFont * 1.5, fontWeight: 800, color: onBand ? '#FFFFFF' : C.accent, letterSpacing: '-.01em' }}>
          {data.title ?? 'Tax Invoice'}
        </div>
        <div style={{ fontSize: baseFont, fontWeight: 700, color: fg, fontVariantNumeric: 'tabular-nums' }}>#{data.number}</div>
        <div style={{ fontSize: baseFont * 0.82, color: fgMuted }}>{L('Date')}: {formatDate(data.date)}</div>
        {s.showDueDate && data.due_date && (
          <div style={{ fontSize: baseFont * 0.82, color: fgMuted }}>{L('Due')}: {formatDate(data.due_date)}</div>
        )}
        {s.showReferenceNumber && data.reference && (
          <div style={{ fontSize: baseFont * 0.82, color: fgMuted }}>{L('Ref')}: {data.reference}</div>
        )}
      </div>
    );
  };

  // ── Header (varies by preset) ─────────────────────────────────────────────
  function Header() {
    // Letterhead pages already carry the logo and company details in their
    // artwork; only the document's own title / number / dates are printed.
    if (letterhead && s.letterheadHideCompany) {
      return <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{docMeta(false)}</div>;
    }
    if (preset.headerVariant === 'band') {
      return (
        <div style={{
          background: C.primary, color: '#fff', borderRadius: 8,
          padding: '16px 20px', display: 'flex', justifyContent: 'space-between',
          alignItems: 'flex-start', gap: 20,
        }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            {logo}
            {companyIdentity(true)}
          </div>
          {docMeta(true)}
        </div>
      );
    }
    if (preset.headerVariant === 'centered') {
      return (
        <div style={{ textAlign: 'center', borderBottom: `2px solid ${C.accent}`, paddingBottom: 14 }}>
          {logo && <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>{logo}</div>}
          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}>{companyIdentity(false)}</div>
          <div style={{ marginTop: 10, fontSize: baseFont * 1.5, fontWeight: 800, color: C.accent }}>
            {data.title ?? 'Tax Invoice'} · #{data.number}
          </div>
          <div style={{ fontSize: baseFont * 0.82, color: C.secondary }}>
            {L('Date')}: {formatDate(data.date)}{s.showDueDate && data.due_date ? `  ·  ${L('Due')}: ${formatDate(data.due_date)}` : ''}
          </div>
        </div>
      );
    }
    // 'split' (corporate) and 'plain' (classic/minimal) share a left-identity /
    // right-meta row; split adds a bordered box around the meta.
    const logoAlign =
      template.logo_position === 'center' ? 'center' :
      template.logo_position === 'right'  ? 'flex-end' : 'flex-start';
    return (
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
        gap: 20, borderBottom: `2px solid ${C.accent}`, paddingBottom: 14,
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: logoAlign, gap: 8 }}>
          {logo}
          {companyIdentity(false)}
        </div>
        <div style={preset.headerVariant === 'split'
          ? { border: `1px solid ${C.hairline}`, borderRadius: 8, padding: '10px 14px' }
          : undefined}>
          {docMeta(false)}
        </div>
      </div>
    );
  }

  // ── Party card ────────────────────────────────────────────────────────────
  function Party({ label, p }: { label: string; p: NonNullable<DocumentData['ship_to']> }) {
    return (
      <div style={{ flex: 1 }}>
        <div style={labelStyle}>{label}</div>
        <div style={{ fontSize: baseFont, fontWeight: 700, color: C.text, marginTop: 2 }}><PaperLink link={p.link} text={p.name} /></div>
        {p.address && <div style={{ fontSize: baseFont * 0.85, color: C.secondary }}>
          {[p.address, p.city, p.country].filter(Boolean).join(', ')}
        </div>}
        {(p.phone || p.email) && <div style={{ fontSize: baseFont * 0.8, color: C.secondary }}>
          {[p.phone, p.email].filter(Boolean).join(' · ')}
        </div>}
        {s.showCustomerTaxNumber && p.trn && (
          <div style={{ fontSize: baseFont * 0.8, color: C.text }}>
            {L(getTaxLabels(preset.forceGstLabels ? 'IN' : (p.country ?? taxCountry)).registrationName)}: {p.trn}
          </div>
        )}
      </div>
    );
  }

  // ── Items table ───────────────────────────────────────────────────────────
  type Col = { key: string; head: string; align: 'start' | 'end'; render: (it: LineItem, i: number) => React.ReactNode };
  const cols: Col[] = [];
  cols.push({ key: 'idx', head: '#', align: 'start', render: (_it, i) => i + 1 });
  if (s.showItemSku) cols.push({ key: 'sku', head: L('SKU'), align: 'start', render: (it) => it.sku ?? '' });
  if (s.showItemBrand) cols.push({ key: 'brand', head: L('Brand'), align: 'start', render: (it) => it.brand ?? '' });
  cols.push({
    key: 'desc', head: L('Description'), align: 'start',
    render: (it) => (
      <div>
        <span><PaperLink link={it.link} text={it.description} /></span>
        {s.showItemDescription && it.description_ar && (
          <div style={{ fontSize: baseFont * 0.78, color: C.secondary }} dir="rtl">{it.description_ar}</div>
        )}
      </div>
    ),
  });
  cols.push({ key: 'qty', head: L('Qty'), align: 'end', render: (it) => `${it.unit_code ? fmtQty(it.quantity) : fmtQty2(it.quantity)}${it.unit_code ? ' ' + it.unit_code : ''}` });
  const prices = !data.hide_amounts;
  if (prices && s.showUnitPrice) cols.push({ key: 'price', head: L('Unit price'), align: 'end', render: (it) => num(it.unit_price) });
  if (prices && s.showDiscount) cols.push({ key: 'disc', head: L('Disc'), align: 'end', render: (it) => it.discount_amount ? num(it.discount_amount) : '—' });
  if (prices && s.showTaxBreakdown && showTax) cols.push({ key: 'tax', head: tax.taxName, align: 'end', render: (it) => it.tax_amount != null ? num(it.tax_amount) : '—' });
  if (prices) cols.push({ key: 'amt', head: L('Amount'), align: 'end', render: (it) => num(it.line_total) });

  const thStyle: CSSProperties = {
    padding: '7px 8px', fontSize: baseFont * 0.78, fontWeight: 700, color: '#fff',
    background: C.primary, textTransform: preset.uppercaseLabels ? 'uppercase' : 'none',
    letterSpacing: preset.uppercaseLabels ? '0.06em' : 'normal',
  };
  const tdBase: CSSProperties = { padding: '7px 8px', fontSize: baseFont * 0.9, color: C.text, fontVariantNumeric: 'tabular-nums' };

  function ItemsTable() {
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <thead>
          <tr>{cols.map((c) => (
            <th key={c.key} style={{ ...thStyle, textAlign: c.align }}>{c.head}</th>
          ))}</tr>
        </thead>
        <tbody>
          {data.items.map((it, i) => {
            const striped = preset.tableVariant === 'striped' && i % 2 === 1;
            const bordered = preset.tableVariant === 'bordered';
            const lined = preset.tableVariant === 'lined';
            return (
              <tr key={i} style={{ background: striped ? '#F8FAFC' : 'transparent' }}>
                {cols.map((c) => (
                  <td key={c.key} style={{
                    ...tdBase, textAlign: c.align,
                    borderBottom: lined ? `1px solid ${C.hairline}` : undefined,
                    border: bordered ? `1px solid ${C.hairline}` : undefined,
                  }}>{c.render(it, i)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  // ── Totals ladder ───────────────────────────────────────────────────────
  function Totals() {
    if (!prices) return null;
    const row = (l: string, v: string, bold = false) => (
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: baseFont * (bold ? 1 : 0.9), fontWeight: bold ? 700 : 500 }}>
        <span style={{ color: bold ? C.text : C.secondary }}>{l}</span>
        <span style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>{v}</span>
      </div>
    );
    return (
      <div style={{ width: '64mm', marginInlineStart: 'auto', marginTop: 10 }}>
        {row(L('Subtotal'), money(data.subtotal))}
        {!!data.discount_total && data.discount_total > 0 && row(L('Discount'), `(${num(data.discount_total)})`)}
        {showTax && row(L(tax.taxName), money(data.tax_total))}
        {!!data.round_off && data.round_off !== 0 && row(L('Round Off'), `${data.round_off > 0 ? '+' : '−'}${num(Math.abs(data.round_off))}`)}
        {!!data.shipping_total && data.shipping_total > 0 && row(L('Shipping'), money(data.shipping_total))}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, padding: '8px 12px', borderRadius: 6, background: C.accent, color: '#fff', fontWeight: 800, fontSize: baseFont * 1.05 }}>
          <span>{L('TOTAL')} {ccy(cur)}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{num(data.grand_total)}</span>
        </div>
        {/* Payments applied → show what's been paid and what's still owed. */}
        {Number(data.paid_amount ?? 0) > 0 && (
          <>
            {row(L('Amount paid'), `(${num(Number(data.paid_amount))})`)}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, padding: '6px 12px', borderRadius: 6, border: `2px solid ${C.accent}`, color: C.text, fontWeight: 800, fontSize: baseFont * 0.95 }}>
              <span>{L('Balance due')} {ccy(cur)}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {num(Number(data.balance_due ?? 0))}
                {Number(data.balance_due ?? 0) <= moneyEpsilon() && (
                  <span style={{ fontSize: baseFont * 0.7, color: '#047857', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 999, padding: '1px 8px', fontWeight: 700 }}>PAID</span>
                )}
              </span>
            </div>
          </>
        )}
      </div>
    );
  }

  // ── Payment body (receipts / vouchers — allocations, not line items) ──────
  function PaymentBody() {
    const allocs = data.allocations ?? [];
    return (
      <>
        {/* Payment method */}
        {/* The account and method are part of the payment record itself, so they
            are always printed (showBankDetails is about the company's own bank
            details block). Missing ones read "Not recorded". */}
        {(

          <div style={{ marginTop: 18 }}>
            <div style={labelStyle}>Payment Method</div>
            <div style={{ fontSize: baseFont * 0.9, color: C.text, lineHeight: 1.7, marginTop: 4 }}>
              <div>Mode: {data.payment_method ?? 'Not recorded'}</div>
              <div>Account: {data.bank_account ?? 'Not recorded'}</div>
              {data.reference && <div>Reference: {data.reference}</div>}
            </div>
          </div>
        )}

        {/* Allocations */}
        <div style={{ marginTop: 18 }}>
          <div style={labelStyle}>Applied To</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
            <thead><tr>{['Document', 'Date', 'Amount', 'Discount', 'Paid'].map((h, i) => (
              <th key={h} style={{ ...thStyle, textAlign: i < 2 ? 'start' : 'end' }}>{h}</th>
            ))}</tr></thead>
            <tbody>
              {allocs.map((a, i) => (
                <tr key={i}>
                  <td style={{ ...tdBase, borderBottom: `1px solid ${C.hairline}` }}><PaperLink link={a.link} text={a.doc_number} /></td>
                  <td style={{ ...tdBase, borderBottom: `1px solid ${C.hairline}` }}>{a.doc_date ? formatDate(a.doc_date) : '—'}</td>
                  <td style={{ ...tdBase, textAlign: 'end', borderBottom: `1px solid ${C.hairline}` }}>{a.original_amount != null ? num(a.original_amount) : '—'}</td>
                  <td style={{ ...tdBase, textAlign: 'end', borderBottom: `1px solid ${C.hairline}` }}>{a.discount_amount ? num(a.discount_amount) : '0.00'}</td>
                  <td style={{ ...tdBase, textAlign: 'end', borderBottom: `1px solid ${C.hairline}` }}>{num(a.applied_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Amount in words + total */}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 18, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '80mm' }}>
            <div style={labelStyle}>Amount in Words</div>
            <div style={{ fontSize: baseFont * 0.9, color: C.text, marginTop: 4 }}>{amountInWords(data.grand_total, cur)}</div>
          </div>
          <div style={{ width: '64mm' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 6, background: C.accent, color: '#fff', fontWeight: 800, fontSize: baseFont * 1.05 }}>
              <span>TOTAL PAID {ccy(cur)}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{num(data.grand_total)}</span>
            </div>
          </div>
        </div>

        {/* Authorisation signatures */}
        {s.showSignature && (
          <div style={{ display: 'flex', gap: 24, marginTop: 36 }}>
            {['Prepared By', 'Approved By', 'Received By'].map(role => (
              <div key={role} style={{ flex: 1 }}>
                <div style={{ borderTop: `1px solid ${C.hairline}`, paddingTop: 6, fontSize: baseFont * 0.8, color: C.secondary }}>{role}</div>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  // ── Page ──────────────────────────────────────────────────────────────────
  // `signature-page` class drives print isolation (see _signature/print.css):
  // on print, everything is hidden except this subtree, anchored to paper 0,0.
  return (
    <FitToWidth>
    <div className="signature-page" style={{
      position: 'relative', width: '210mm', minHeight: '297mm', background: C.paper,
      fontFamily: fontStack, fontSize: baseFont, color: C.text,
      // A letterhead reserves its own header / footer bands; content stays between them.
      padding: letterhead ? `${s.letterheadTopMm}mm 16mm ${s.letterheadBottomMm}mm` : '16mm 16mm 16mm',
      boxSizing: 'border-box',
      // Own stacking context, so the letterhead (z-index -1) sits above the
      // paper colour but below every line of the document.
      isolation: 'isolate',
      // Flex column so the Payment Details / Signatory / QR block can be pinned to
      // the bottom of the page (marginTop:auto below) — identical in preview + print,
      // regardless of how many line items the document has.
      display: 'flex', flexDirection: 'column',
    }}>
      {/* An <img>, not a CSS background: browsers print images by default but
          drop background images unless the user ticks "Background graphics". */}
      {letterhead && (
        <img src={letterhead} alt="" aria-hidden="true" style={{
          position: 'absolute', top: 0, left: 0, width: '210mm', height: '297mm',
          objectFit: 'fill', zIndex: -1, pointerEvents: 'none',
        }} />
      )}
      {preset.accentStrip && !letterhead && (
        <div style={{ position: 'absolute', insetBlock: 0, insetInlineStart: 0, width: '4mm', background: C.accent }} />
      )}

      <Header />

      <div style={{ display: 'flex', gap: 16, marginTop: 20 }}>
        <Party label={data.party_label ?? L('Bill To')} p={data.bill_to} />
        {data.ship_to && data.ship_to.address !== data.bill_to.address && (
          <Party label={L('Ship To')} p={data.ship_to} />
        )}
      </div>
      <RelatedDocs data={data} style={{ marginTop: 10, fontSize: baseFont * 0.85 }} />

      {/* Salesperson / Warehouse meta line (each behind its toggle) */}
      {((s.showSalesperson && data.salesperson_name) || (s.showWarehouse && data.warehouse_name)) && (
        <div style={{ display: 'flex', gap: 20, marginTop: 12, fontSize: baseFont * 0.85, color: C.secondary }}>
          {s.showSalesperson && data.salesperson_name && (
            <span>{L('Salesperson')}: <span style={{ color: C.text, fontWeight: 600 }}>{data.salesperson_name}</span></span>
          )}
          {s.showWarehouse && data.warehouse_name && (
            <span>{L('Warehouse')}: <span style={{ color: C.text, fontWeight: 600 }}>{data.warehouse_name}</span></span>
          )}
        </div>
      )}

      {isPayment ? <PaymentBody /> : <>
      <div style={{ marginTop: 18 }}>
        <div style={labelStyle}>{L('Line Items')}</div>
        <ItemsTable />
      </div>

      <Totals />

      <PaymentDetailsSection data={data} colors={{ text: C.text, muted: C.secondary, hairline: C.hairline }}
        baseFont={baseFont} money={money} labelStyle={labelStyle} />

      {/* Per-rate tax breakdown */}
      {prices && s.showTaxBreakdown && data.vat_breakdown && data.vat_breakdown.length > 0 && (
        <div style={{ marginTop: 18, maxWidth: '90mm' }}>
          <div style={labelStyle}>{L(`${tax.taxName} Summary`)}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, fontSize: baseFont * 0.85 }}>
            <thead><tr>{[L('Rate'), L('Taxable'), L(tax.taxName)].map((h, i) => (
              <th key={h} style={{ ...thStyle, fontSize: baseFont * 0.72, textAlign: i === 0 ? 'start' : 'end' }}>{h}</th>
            ))}</tr></thead>
            <tbody>{data.vat_breakdown.map((r, i) => (
              <tr key={i}>
                <td style={{ ...tdBase, borderBottom: `1px solid ${C.hairline}` }}>{r.rate}%</td>
                <td style={{ ...tdBase, textAlign: 'end', borderBottom: `1px solid ${C.hairline}` }}>{num(r.taxable)}</td>
                <td style={{ ...tdBase, textAlign: 'end', borderBottom: `1px solid ${C.hairline}` }}>{num(r.tax)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {/* Payment terms (shown when the toggle is on and terms text is set) */}
      {prices && s.showPaymentTerms && (s.paymentTermsEn || s.paymentTermsAr) && (
        <div style={{ marginTop: 18, maxWidth: '120mm' }}>
          <div style={labelStyle}>{L('Payment Terms')}</div>
          {s.paymentTermsEn && <div style={{ fontSize: baseFont * 0.85, color: C.text, marginTop: 4, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{s.paymentTermsEn}</div>}
          {s.paymentTermsAr && <div style={{ fontSize: baseFont * 0.85, color: C.text, marginTop: 4, lineHeight: 1.6, whiteSpace: 'pre-wrap' }} dir="rtl">{s.paymentTermsAr}</div>}
        </div>
      )}

      {/* Bank details + signature row — pinned to the bottom of the page
          (marginTop:auto) so it sits in the same place every time, in both the
          on-screen preview and the printed/exported PDF. paddingTop keeps a
          minimum gap when the items already fill most of the page. */}
      <div style={{ display: 'flex', gap: 24, marginTop: 'auto', paddingTop: 22, flexWrap: 'wrap' }}>
        {prices && s.showBankDetails && banking && (
          <div style={{ flex: 1, minWidth: '70mm' }}>
            <div style={labelStyle}>{L('Payment Details')}</div>
            <div style={{ fontSize: baseFont * 0.85, color: C.text, lineHeight: 1.6, marginTop: 4 }}>
              {banking.account_name && <div>Account: {banking.account_name}</div>}
              {banking.bank_name && <div>Bank: {banking.bank_name}</div>}
              {banking.account_number && <div>A/C No: {banking.account_number}</div>}
              {banking.iban && <div>IBAN: {banking.iban}</div>}
            </div>
          </div>
        )}
        {s.showSignature && (
          <div style={{ width: '60mm', alignSelf: 'flex-end' }}>
            <div style={{ borderTop: `1px solid ${C.hairline}`, marginTop: 28, paddingTop: 6, fontSize: baseFont * 0.8, color: C.secondary, textAlign: 'center' }}>
              {data.signed_by || s.signatureLabel || L('Authorised Signatory')}
            </div>
          </div>
        )}
        {/* B3 — the ZATCA QR is required on Saudi invoices, so it prints
            whenever a payload exists (only Saudi documents carry one). */}
        {data.qr_payload && (s.showQR || printsArabic(data.company.country)) && (
          <div style={{ alignSelf: 'flex-end' }}><ZatcaQrSvg payload={data.qr_payload} /></div>
        )}
      </div>
      </>}

      {/* Footer strip */}
      {s.showFooter && !letterhead && (s.footerEn || s.footerAr) && (
        <div style={{
          position: 'absolute', insetInline: 0, bottom: 0, background: C.primary, color: '#fff',
          padding: '8px 16mm', fontSize: baseFont * 0.78, display: 'flex', justifyContent: 'space-between', gap: 12,
        }}>
          <span>{s.footerEn}</span>
          {s.footerAr && <span dir="rtl">{s.footerAr}</span>}
        </div>
      )}
    </div>
    </FitToWidth>
  );
}
