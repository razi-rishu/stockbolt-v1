/**
 * Print engine — shared types (Phase 15).
 *
 * The single source of truth for the customizable print template record and
 * its section-toggle settings. The data adapter imports these (type-only) for
 * its `printTemplates` API; the renderer + editor import them at runtime.
 */

export type TemplateStyle =
  | 'classic'    // current look — backward-compatible default
  | 'modern'
  | 'minimal'
  | 'corporate'
  | 'gcc'
  | 'india_gst';

export type FontFamily = 'Inter' | 'Roboto' | 'Poppins' | 'Open Sans';
export type FontSize   = 'small' | 'medium' | 'large';
export type LogoPosition = 'left' | 'center' | 'right';
export type LogoSize     = 'small' | 'medium' | 'large';

/** Document types that can have a default template assigned. */
export type PrintDocumentType =
  | 'sales_invoice'
  | 'quotation'
  | 'credit_note'
  | 'debit_note'
  | 'delivery_note'
  | 'purchase_order'
  | 'purchase_invoice'
  | 'payment_receipt'
  | 'payment_voucher'
  | 'statement';

/**
 * Section-visibility toggles + footer text, persisted in the JSONB `settings`
 * column. Every flag defaults to TRUE (except warehouse) so older templates
 * that predate a new key keep showing everything — backward compatible.
 */
export interface TemplateSettings {
  showLogo:              boolean;
  showDueDate:           boolean;
  showBankDetails:       boolean;
  showSalesperson:       boolean;
  showPaymentTerms:      boolean;
  showCustomerTaxNumber: boolean;
  showQR:                boolean;
  showSignature:         boolean;
  showFooter:            boolean;
  showItemSku:           boolean;
  showItemBrand:         boolean;
  showItemDescription:   boolean;
  showUnitPrice:         boolean;
  showDiscount:          boolean;
  showTaxBreakdown:      boolean;
  showWarehouse:         boolean;
  showReferenceNumber:   boolean;
  /** Footer strip text — carried per template so it travels with the design. */
  footerEn:              string;
  footerAr:              string;
  /** Payment-terms text — shown on the document when showPaymentTerms is on. */
  paymentTermsEn:        string;
  paymentTermsAr:        string;
  /** Bank / payment details — shown when showBankDetails is on. */
  bankAccountName:       string;
  bankName:              string;
  bankAccountNumber:     string;
  bankIban:              string;
  /** Label under the signature line (defaults to "Authorised Signatory"). */
  signatureLabel:        string;
  /**
   * Letterhead — the company's own designed A4 page (image), printed behind
   * the document. Empty = no letterhead. The top/bottom space keeps the
   * document clear of the letterhead's own header and footer artwork.
   */
  letterheadUrl:         string;
  letterheadTopMm:       number;
  letterheadBottomMm:    number;
  /** Hide StockBolt's logo + company block — the letterhead already shows them. */
  letterheadHideCompany: boolean;
  /**
   * Page layout. 'elegant' swaps in ElegantDocTemplate (header photo, rounded
   * panels, contact footer bar). Kept in settings rather than template_style
   * so it needs no change to that column's CHECK constraint.
   */
  layout:                'standard' | 'elegant';
  /** Elegant layout wording + header photo. One entry per line where noted. */
  tagline:               string;
  subtitle:              string;
  heroImageUrl:          string;
  heroWords:             string;   // one word per line, beside the photo
  introText:             string;
  termsEn:               string;   // one term per line; the document's own terms win
  showCustomerAcceptance: boolean;
}

/** A saved print template row (mirrors the print_templates table). */
export interface PrintTemplate {
  id:              string;
  company_id:      string;
  name:            string;
  template_style:  TemplateStyle;
  primary_color:   string;
  secondary_color: string;
  accent_color:    string;
  text_color:      string;
  font_family:     FontFamily;
  font_size:       FontSize;
  logo_position:   LogoPosition;
  logo_size:       LogoSize;
  is_default:      boolean;
  settings:        TemplateSettings;
  created_at?:     string;
  updated_at?:     string;
}

/** Default-toggle set: everything visible except warehouse. */
export const DEFAULT_TEMPLATE_SETTINGS: TemplateSettings = {
  showLogo:              true,
  showDueDate:           true,
  showBankDetails:       true,
  showSalesperson:       true,
  showPaymentTerms:      true,
  showCustomerTaxNumber: true,
  showQR:                true,
  showSignature:         true,
  showFooter:            true,
  showItemSku:           true,
  // Off by default: turning it on adds a column to printed documents, which
  // should be a decision, not something a release does to every tenant.
  showItemBrand:         false,
  showItemDescription:   true,
  showUnitPrice:         true,
  showDiscount:          true,
  showTaxBreakdown:      true,
  showWarehouse:         false,
  showReferenceNumber:   true,
  footerEn:              '',
  footerAr:              '',
  paymentTermsEn:        '',
  paymentTermsAr:        '',
  bankAccountName:       '',
  bankName:              '',
  bankAccountNumber:     '',
  bankIban:              '',
  signatureLabel:        '',
  letterheadUrl:         '',
  letterheadTopMm:       45,
  letterheadBottomMm:    30,
  letterheadHideCompany: true,
  layout:                'standard',
  tagline:               '',
  subtitle:              '',
  heroImageUrl:          '',
  heroWords:             '',
  introText:             '',
  termsEn:               '',
  showCustomerAcceptance: true,
};

/**
 * Normalise a possibly-partial settings blob (from the DB JSONB, which may
 * predate newer keys) into a fully-populated TemplateSettings. Missing keys
 * fall back to the all-visible defaults — backward compatible.
 */
export function normalizeSettings(raw: unknown): TemplateSettings {
  const r = (raw ?? {}) as Partial<TemplateSettings>;
  return { ...DEFAULT_TEMPLATE_SETTINGS, ...r };
}
